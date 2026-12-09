import { parseMembership, type Membership } from "../lib/membership";
import { PLAN_ID, PROJECT, RELEASES_SUITE_ID } from "../lib/plan";
import { buildManualTestVolume, type ManualTestVolume } from "../lib/volume";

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

async function readJson<T>(response: Response): Promise<T> {
    const text = await response.text();
    if (!text.trim()) {
        throw new Error(`Azure DevOps returned an empty response (${response.status}).`);
    }
    try {
        return JSON.parse(text) as T;
    } catch {
        throw new Error(`Azure DevOps returned an unreadable response (${response.status}).`);
    }
}

async function adoJson<T>(path: string, signal: AbortSignal): Promise<T> {
    const response = await adoResponse(path, signal);
    if (!response.ok) {
        throw new Error(`Azure DevOps request failed (${response.status}).`);
    }
    return readJson<T>(response);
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
        const data = await readJson<{ value?: AdoUpdate[] }>(response);
        const page = data.value ?? [];
        updates.push(...page);
        if (page.length < 200) return updates;
        skip += page.length;
    }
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
        const data = await readJson<{ value?: WorkItem[] }>(response);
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

    await fetchTitles(
        [...membership.keys()].filter((id) => id !== RELEASES_SUITE_ID),
        titles,
        signal,
    );

    return buildManualTestVolume({
        planId: PLAN_ID,
        planTitle: titles.get(PLAN_ID) ?? "Test plan",
        suiteId: RELEASES_SUITE_ID,
        suiteTitle: titles.get(RELEASES_SUITE_ID) ?? "Realtime Releases",
        updatedAt: typeof changed === "string" ? changed : null,
        membership,
        titles,
    });
}

export { isAbort };
