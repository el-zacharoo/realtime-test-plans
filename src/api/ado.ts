import { parseMembership, type Membership } from "../lib/membership";
import { PLAN_ID, PROJECT, RELEASES_SUITE_ID } from "../lib/plan";
import {
    addOutcomeCounts,
    buildManualTestVolume,
    classifyOutcome,
    emptyOutcomeCounts,
    OUTCOME_KEYS,
    type ManualTestVolume,
    type SuiteRun,
} from "../lib/volume";

const API = "7.1";
const AUDIT_FIELD = "Microsoft.VSTS.TCM.TestSuiteAudit";
const POOL = 6;

export class AuthError extends Error {
    constructor(message = "Azure DevOps rejected the token. Reconnect with a current personal access token.") {
        super(message);
        this.name = "AuthError";
    }
}

interface AdoUpdate {
    id: number;
    fields?: Record<string, { newValue?: unknown }>;
}

interface WorkItem {
    id: number;
    fields: Record<string, unknown>;
}

interface TestPoint {
    outcome?: unknown;
    lastResult?: { outcome?: unknown; completedDate?: string };
    results?: {
        outcome?: unknown;
        lastResultDetails?: { dateCompleted?: string };
    };
}

type PointSource = "test" | "testplan";

function isAbort(error: unknown): boolean {
    return error instanceof DOMException && error.name === "AbortError";
}

async function adoResponse(path: string, signal: AbortSignal): Promise<Response> {
    const response = await fetch(path, { credentials: "include", signal });
    if (response.status === 401 || response.status === 203 || response.status === 302) {
        throw new AuthError();
    }
    return response;
}

async function adoJson<T>(path: string, signal: AbortSignal): Promise<T> {
    const response = await adoResponse(path, signal);
    if (!response.ok) {
        throw new Error(`Azure DevOps request failed (${response.status}).`);
    }
    return (await response.json()) as T;
}

function messagesFrom(updates: AdoUpdate[]): string[] {
    return updates
        .slice()
        .sort((a, b) => a.id - b.id)
        .map((update) => update.fields?.[AUDIT_FIELD]?.newValue)
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
}

async function fetchUpdates(id: number, signal: AbortSignal): Promise<AdoUpdate[] | null> {
    const updates: AdoUpdate[] = [];
    let skip = 0;
    for (;;) {
        const path = `/ado-api/${encodeURIComponent(PROJECT)}/_apis/wit/workItems/${id}/updates?$top=200&$skip=${skip}&api-version=${API}`;
        const response = await adoResponse(path, signal);
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`Couldn't read suite ${id} (${response.status}).`);
        const data = (await response.json()) as { value?: AdoUpdate[] };
        const page = data.value ?? [];
        updates.push(...page);
        if (page.length < 200) return updates;
        skip += page.length;
    }
}

function pointOutcome(point: TestPoint): unknown {
    const candidates = [point.lastResult?.outcome, point.results?.outcome, point.outcome];
    for (const candidate of candidates) {
        if (classifyOutcome(candidate) !== "notRun") return candidate;
    }
    return candidates.find((candidate) => candidate != null && candidate !== "") ?? candidates[0];
}

function pointCompletedAt(point: TestPoint): string | null {
    const outcome = classifyOutcome(pointOutcome(point));
    if (outcome === "notRun" || outcome === "notApplicable") return null;
    const completed = point.results?.lastResultDetails?.dateCompleted ?? point.lastResult?.completedDate;
    return typeof completed === "string" && completed.trim() ? completed : null;
}

function tallyPoints(points: TestPoint[]): SuiteRun {
    const counts = emptyOutcomeCounts();
    let at: string | null = null;
    for (const point of points) {
        counts[classifyOutcome(pointOutcome(point))] += 1;
        const completed = pointCompletedAt(point);
        if (completed && (!at || completed > at)) at = completed;
    }
    return { at, counts };
}

function pointTotal(run: SuiteRun): number {
    let total = 0;
    for (const key of OUTCOME_KEYS) total += run.counts[key];
    return total;
}

function pointsPath(suiteId: number, source: PointSource, continuation: string): string {
    const token = continuation ? `&continuationToken=${encodeURIComponent(continuation)}` : "";
    const project = encodeURIComponent(PROJECT);
    if (source === "testplan") {
        return `/ado-api/${project}/_apis/testplan/Plans/${PLAN_ID}/Suites/${suiteId}/TestPoint?includePointDetails=true&api-version=${API}${token}`;
    }
    return `/ado-api/${project}/_apis/test/Plans/${PLAN_ID}/Suites/${suiteId}/points?api-version=${API}${token}`;
}

async function readSuitePoints(
    suiteId: number,
    source: PointSource,
    signal: AbortSignal,
): Promise<{ run: SuiteRun; unavailable: boolean; missing: boolean }> {
    let run = tallyPoints([]);
    let continuation = "";
    let page = 0;
    for (;;) {
        // Do not use adoResponse. A 401 here means this token cannot read test
        // results. The release dashboard only needs Work Items (Read), and
        // treating this 401 as a rejected PAT signs the user straight back out.
        const response = await fetch(pointsPath(suiteId, source, continuation), { credentials: "include", signal });
        if (response.status === 401 || response.status === 403 || response.status === 302 || response.status === 203) {
            return { run, unavailable: true, missing: false };
        }
        if (response.status === 404 || response.status === 400) {
            return { run, unavailable: false, missing: page === 0 };
        }
        if (!response.ok) throw new Error(`Couldn't read test results for suite ${suiteId} (${response.status}).`);
        const data = (await response.json()) as { value?: TestPoint[]; continuationToken?: string };
        const tally = tallyPoints(data.value ?? []);
        run = {
            at: tally.at && (!run.at || tally.at > run.at) ? tally.at : run.at,
            counts: addOutcomeCounts(run.counts, tally.counts),
        };
        page += 1;
        const next = response.headers.get("x-ms-continuationtoken") || data.continuationToken || "";
        if (!next || next === continuation) return { run, unavailable: false, missing: false };
        continuation = next;
    }
}

async function fetchSuiteLastRun(
    suiteId: number,
    source: PointSource,
    signal: AbortSignal,
): Promise<{ run: SuiteRun; unavailable: boolean; missing: boolean }> {
    return readSuitePoints(suiteId, source, signal);
}

async function fetchLastRuns(
    ids: number[],
    signal: AbortSignal,
): Promise<{ runs: Map<number, SuiteRun>; known: boolean }> {
    const runs = new Map<number, SuiteRun>();
    if (!ids.length) return { runs, known: true };
    let source: PointSource = "test";
    let first = await fetchSuiteLastRun(ids[0], source, signal);
    if (first.unavailable) return { runs, known: false };
    if (first.missing || pointTotal(first.run) === 0) {
        const alt = await fetchSuiteLastRun(ids[0], "testplan", signal);
        if (alt.unavailable) return { runs, known: false };
        if (first.missing || (!alt.missing && pointTotal(alt.run) > pointTotal(first.run))) {
            source = "testplan";
            first = alt;
        }
    }
    runs.set(ids[0], first.run);
    let cursor = 1;
    let unavailable = false;

    async function run(): Promise<void> {
        for (;;) {
            if (signal.aborted) throw new DOMException("Aborted", "AbortError");
            const index = cursor;
            cursor += 1;
            if (index >= ids.length || unavailable) return;
            const result = await fetchSuiteLastRun(ids[index], source, signal);
            if (result.unavailable) {
                unavailable = true;
                return;
            }
            runs.set(ids[index], result.run);
        }
    }

    await Promise.all(Array.from({ length: Math.min(POOL, ids.length) }, () => run()));
    return { runs, known: !unavailable };
}

async function fetchTitles(ids: number[], into: Map<number, string>, signal: AbortSignal): Promise<void> {
    async function load(chunk: number[]): Promise<void> {
        if (!chunk.length) return;
        const path = `/ado-api/_apis/wit/workitems?ids=${chunk.join(",")}&fields=System.Id,System.Title&api-version=${API}`;
        const response = await adoResponse(path, signal);
        if (!response.ok) {
            if (chunk.length === 1) return;
            const mid = Math.ceil(chunk.length / 2);
            await load(chunk.slice(0, mid));
            await load(chunk.slice(mid));
            return;
        }
        const data = (await response.json()) as { value?: WorkItem[] };
        for (const item of data.value ?? []) {
            const title = item.fields["System.Title"];
            if (typeof title === "string" && title.trim()) into.set(item.id, title);
        }
    }

    for (let index = 0; index < ids.length; index += 200) {
        await load(ids.slice(index, index + 200));
    }
}

function walkSuites(
    rootChildren: number[],
    membership: Map<number, Membership>,
    signal: AbortSignal,
    onProgress: (read: number) => void,
): Promise<void> {
    const seen = new Set<number>([RELEASES_SUITE_ID, ...rootChildren]);
    const queue = [...rootChildren];
    let active = 0;
    let settled = false;

    return new Promise((resolve, reject) => {
        const finish = (error?: unknown) => {
            if (settled) return;
            settled = true;
            if (error) reject(error);
            else resolve();
        };
        const launch = () => {
            if (settled) return;
            if (signal.aborted) {
                finish(new DOMException("Aborted", "AbortError"));
                return;
            }
            while (active < POOL && queue.length > 0) {
                const id = queue.shift();
                if (id == null) break;
                active += 1;
                fetchUpdates(id, signal)
                    .then((updates) => {
                        if (settled) return;
                        const parsed = parseMembership(messagesFrom(updates ?? []));
                        membership.set(id, parsed);
                        for (const child of parsed.suites) {
                            if (seen.has(child)) continue;
                            seen.add(child);
                            queue.push(child);
                        }
                        active -= 1;
                        onProgress(membership.size);
                        if (active === 0 && queue.length === 0) finish();
                        else launch();
                    })
                    .catch((error: unknown) => finish(error));
            }
            if (active === 0 && queue.length === 0) finish();
        };
        launch();
    });
}

export async function loadManualTestVolume(
    signal: AbortSignal,
    onProgress: (read: number) => void,
): Promise<ManualTestVolume> {
    const meta = await adoJson<{ value?: WorkItem[] }>(
        `/ado-api/_apis/wit/workitems?ids=${PLAN_ID},${RELEASES_SUITE_ID}&fields=System.Id,System.Title,System.ChangedDate&api-version=${API}`,
        signal,
    );
    const items = meta.value ?? [];
    const plan = items.find((item) => item.id === PLAN_ID);
    const suite = items.find((item) => item.id === RELEASES_SUITE_ID);
    if (!suite) throw new Error("Couldn't find the Realtime Releases suite in the RealTime project.");

    const rootUpdates = await fetchUpdates(RELEASES_SUITE_ID, signal);
    if (!rootUpdates) throw new Error("Couldn't find the Realtime Releases suite in the RealTime project.");

    const membership = new Map<number, Membership>();
    const root = parseMembership(messagesFrom(rootUpdates));
    membership.set(RELEASES_SUITE_ID, root);
    onProgress(1);
    await walkSuites(root.suites, membership, signal, onProgress);

    const titles = new Map<number, string>();
    const planTitle = plan?.fields["System.Title"];
    const suiteTitle = suite.fields["System.Title"];
    if (typeof planTitle === "string") titles.set(PLAN_ID, planTitle);
    if (typeof suiteTitle === "string") titles.set(RELEASES_SUITE_ID, suiteTitle);
    const changed = suite.fields["System.ChangedDate"];

    const suiteIds = [...membership.keys()];
    const withCases = suiteIds.filter((id) => (membership.get(id)?.cases.length ?? 0) > 0);
    const [, runs] = await Promise.all([
        fetchTitles(
            suiteIds.filter((id) => id !== RELEASES_SUITE_ID),
            titles,
            signal,
        ),
        fetchLastRuns(withCases, signal),
    ]);

    return buildManualTestVolume({
        planId: PLAN_ID,
        planTitle: titles.get(PLAN_ID) ?? "Test plan",
        suiteId: RELEASES_SUITE_ID,
        suiteTitle: titles.get(RELEASES_SUITE_ID) ?? "Realtime Releases",
        updatedAt: typeof changed === "string" ? changed : null,
        membership,
        titles,
        lastRunAt: runs.runs,
        runsKnown: runs.known,
    });
}

export { isAbort };
