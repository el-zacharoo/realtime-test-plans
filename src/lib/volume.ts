import { THROUGH_RELEASE } from "./plan";
import type { Membership } from "./membership";

export type Bucket = "preProduction" | "integration" | "testEnvironment" | "other";

export const BUCKETS: { key: Bucket; label: string; short: string }[] = [
    { key: "preProduction", label: "Pre-production", short: "Pre-prod" },
    { key: "integration", label: "Integration", short: "Integration" },
    { key: "testEnvironment", label: "Test environment", short: "Test env" },
    { key: "other", label: "Other folders", short: "Other" },
];

export const OUTCOME_KEYS = [
    "passed",
    "failed",
    "error",
    "timeout",
    "aborted",
    "blocked",
    "warning",
    "inconclusive",
    "inProgress",
    "paused",
    "notApplicable",
    "notRun",
] as const;

export type RunOutcome = (typeof OUTCOME_KEYS)[number];

export type OutcomeCounts = Record<RunOutcome, number>;

export interface SuiteRun {
    at: string | null;
    counts: OutcomeCounts;
}

const OUTCOME_ALIAS: Record<string, RunOutcome> = {
    passed: "passed",
    failed: "failed",
    error: "error",
    timeout: "timeout",
    aborted: "aborted",
    blocked: "blocked",
    warning: "warning",
    inconclusive: "inconclusive",
    paused: "paused",
    inprogress: "inProgress",
    notapplicable: "notApplicable",
    notexecuted: "notRun",
    notready: "notRun",
    unspecified: "notRun",
    none: "notRun",
};

const RUN_STATUS: Record<RunOutcome, { label: string; className: string }> = {
    passed: { label: "Passed", className: "status-passed" },
    failed: { label: "Failed", className: "status-failed" },
    error: { label: "Error", className: "status-failed" },
    timeout: { label: "Timeout", className: "status-failed" },
    aborted: { label: "Aborted", className: "status-aborted" },
    blocked: { label: "Blocked", className: "status-blocked" },
    warning: { label: "Warning", className: "status-warning" },
    inconclusive: { label: "Inconclusive", className: "status-warning" },
    inProgress: { label: "In progress", className: "status-progress" },
    paused: { label: "Paused", className: "status-progress" },
    notApplicable: { label: "Not applicable", className: "status-na" },
    notRun: { label: "Not run", className: "status-notrun" },
};

export function emptyOutcomeCounts(): OutcomeCounts {
    return {
        passed: 0,
        failed: 0,
        error: 0,
        timeout: 0,
        aborted: 0,
        blocked: 0,
        warning: 0,
        inconclusive: 0,
        inProgress: 0,
        paused: 0,
        notApplicable: 0,
        notRun: 0,
    };
}

const OUTCOME_CODE: Record<number, RunOutcome> = {
    0: "notRun",
    1: "notRun",
    2: "passed",
    3: "failed",
    4: "inconclusive",
    5: "timeout",
    6: "aborted",
    7: "blocked",
    8: "notRun",
    9: "warning",
    10: "error",
    11: "notApplicable",
    12: "paused",
    13: "inProgress",
    14: "notApplicable",
};

export function classifyOutcome(raw: unknown): RunOutcome {
    if (typeof raw === "number") return OUTCOME_CODE[raw] ?? "notRun";
    if (typeof raw !== "string" || !raw.trim()) return "notRun";
    return OUTCOME_ALIAS[raw.trim().toLowerCase()] ?? "notRun";
}

export function addOutcomeCounts(left: OutcomeCounts, right: OutcomeCounts): OutcomeCounts {
    const sum = emptyOutcomeCounts();
    for (const key of OUTCOME_KEYS) sum[key] = left[key] + right[key];
    return sum;
}

export function summaryOutcome(counts: OutcomeCounts): RunOutcome {
    if (counts.failed) return "failed";
    if (counts.error) return "error";
    if (counts.timeout) return "timeout";
    if (counts.aborted) return "aborted";
    if (counts.blocked) return "blocked";
    if (counts.warning) return "warning";
    if (counts.inconclusive) return "inconclusive";
    if (counts.inProgress) return "inProgress";
    if (counts.paused) return "paused";
    if (counts.notRun) return counts.passed ? "inProgress" : "notRun";
    if (counts.passed) return "passed";
    if (counts.notApplicable) return "notApplicable";
    return "notRun";
}

export function outcomeSlices(counts: OutcomeCounts): { outcome: RunOutcome; label: string; count: number; className: string }[] {
    return OUTCOME_KEYS.map((outcome) => ({
        outcome,
        label: RUN_STATUS[outcome].label,
        count: counts[outcome],
        className: RUN_STATUS[outcome].className,
    })).filter((slice) => slice.count > 0);
}

export function formatRun(outcome: RunOutcome, at: string | null, known: boolean): { text: string; className: string } {
    if (!known) {
        const date = formatNzDate(at);
        return { text: date ? `Last run ${date}` : "—", className: "" };
    }
    const status = RUN_STATUS[outcome];
    const date = formatNzDate(at);
    const text = !date || outcome === "notRun" ? status.label : `${status.label} · ${date}`;
    return { text, className: status.className };
}

export interface SuiteNode {
    id: number;
    title: string;
    directCases: number;
    totalCases: number;
    lastRunAt: string | null;
    outcome: RunOutcome;
    counts: OutcomeCounts;
    children: SuiteNode[];
}

export interface ReleaseVolume {
    id: number;
    title: string;
    number: number | null;
    totalCases: number;
    lastRunAt: string | null;
    outcome: RunOutcome;
    buckets: Record<Bucket, number>;
    tree: SuiteNode;
}

export interface TrendSlot {
    number: number;
    label: string;
    release: ReleaseVolume | null;
}

export interface ManualTestVolume {
    planId: number;
    planTitle: string;
    suiteId: number;
    suiteTitle: string;
    updatedAt: string | null;
    runsKnown: boolean;
    distinctCases: number;
    releases: ReleaseVolume[];
    otherSuites: ReleaseVolume[];
    slots: TrendSlot[];
}

export function bucketForTitle(title: string): Bucket {
    const name = title.trim().toLowerCase();
    if (name.startsWith("pre-prod") || name.startsWith("preprod") || name.startsWith("pre prod")) {
        return "preProduction";
    }
    if (name.startsWith("integration")) return "integration";
    if (name.startsWith("test env") || name.startsWith("test environment")) return "testEnvironment";
    return "other";
}

export function releaseNumber(title: string): number | null {
    const match = /^\s*Release\s+(\d+(?:\.\d+)?)\b/i.exec(title);
    if (!match) return null;
    const value = Number(match[1]);
    return Number.isFinite(value) ? value : null;
}

export function testLabel(count: number): string {
    return `${count.toLocaleString("en-NZ")} ${count === 1 ? "test case" : "test cases"}`;
}

export function formatNzDate(iso: string | null): string | null {
    if (!iso) return null;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat("en-NZ", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Pacific/Auckland",
    }).format(date);
}

function laterDate(current: string | null, next: string | null): string | null {
    if (!current) return next;
    if (!next) return current;
    return next > current ? next : current;
}

export function latestRelease(releases: ReleaseVolume[]): ReleaseVolume | null {
    let best: ReleaseVolume | null = null;
    for (const release of releases) {
        if (release.number == null) continue;
        if (!best || release.number > (best.number ?? 0)) best = release;
    }
    return best;
}

function emptyBuckets(): Record<Bucket, number> {
    return { preProduction: 0, integration: 0, testEnvironment: 0, other: 0 };
}

export function buildManualTestVolume(input: {
    planId: number;
    planTitle: string;
    suiteId: number;
    suiteTitle: string;
    updatedAt: string | null;
    membership: Map<number, Membership>;
    titles: Map<number, string>;
    lastRunAt?: Map<number, SuiteRun>;
    runsKnown?: boolean;
    through?: number;
}): ManualTestVolume {
    const through = input.through ?? THROUGH_RELEASE;
    const membership = input.membership;
    const titles = input.titles;
    const directRuns = input.lastRunAt ?? new Map<number, SuiteRun>();
    const caseCache = new Map<number, Set<number>>();

    function caseSet(id: number, stack: Set<number>): Set<number> {
        if (stack.has(id)) return new Set();
        const cached = caseCache.get(id);
        if (cached) return cached;
        const node = membership.get(id) ?? { suites: [], cases: [] };
        stack.add(id);
        const acc = new Set(node.cases);
        for (const child of node.suites) {
            for (const caseId of caseSet(child, stack)) acc.add(caseId);
        }
        stack.delete(id);
        caseCache.set(id, acc);
        return acc;
    }

    function buildTree(id: number, stack: Set<number>): SuiteNode {
        const node = membership.get(id) ?? { suites: [], cases: [] };
        const title = titles.get(id) ?? `Suite ${id}`;
        if (stack.has(id)) {
            return {
                id,
                title,
                directCases: node.cases.length,
                totalCases: 0,
                lastRunAt: null,
                outcome: "notRun",
                counts: emptyOutcomeCounts(),
                children: [],
            };
        }
        stack.add(id);
        const children = node.suites.map((child) => buildTree(child, stack));
        stack.delete(id);
        const own = directRuns.get(id) ?? { at: null, counts: emptyOutcomeCounts() };
        const counts = children.reduce((sum, child) => addOutcomeCounts(sum, child.counts), own.counts);
        const lastRunAt = children.reduce((latest, child) => laterDate(latest, child.lastRunAt), own.at);
        return {
            id,
            title,
            directCases: node.cases.length,
            totalCases: caseSet(id, new Set()).size,
            lastRunAt,
            outcome: summaryOutcome(counts),
            counts,
            children,
        };
    }

    function bucketsFor(id: number): Record<Bucket, number> {
        const node = membership.get(id) ?? { suites: [], cases: [] };
        const sets: Record<Bucket, Set<number>> = {
            preProduction: new Set(),
            integration: new Set(),
            testEnvironment: new Set(),
            other: new Set(node.cases),
        };
        for (const child of node.suites) {
            const bucket = bucketForTitle(titles.get(child) ?? "");
            for (const caseId of caseSet(child, new Set())) sets[bucket].add(caseId);
        }
        const counts = emptyBuckets();
        for (const bucket of BUCKETS) counts[bucket.key] = sets[bucket.key].size;
        return counts;
    }

    function toRelease(id: number): ReleaseVolume {
        const title = titles.get(id) ?? `Suite ${id}`;
        const tree = buildTree(id, new Set());
        return {
            id,
            title,
            number: releaseNumber(title),
            totalCases: caseSet(id, new Set()).size,
            lastRunAt: tree.lastRunAt,
            outcome: tree.outcome,
            buckets: bucketsFor(id),
            tree,
        };
    }

    const root = membership.get(input.suiteId) ?? { suites: [], cases: [] };
    const children = root.suites.map(toRelease);
    const releases = children
        .filter((release) => release.number != null)
        .sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
    const otherSuites = children.filter((release) => release.number == null);

    return {
        planId: input.planId,
        planTitle: input.planTitle,
        suiteId: input.suiteId,
        suiteTitle: input.suiteTitle,
        updatedAt: input.updatedAt,
        runsKnown: input.runsKnown ?? true,
        distinctCases: caseSet(input.suiteId, new Set()).size,
        releases,
        otherSuites,
        slots: trendSlots(releases, through),
    };
}

export function trendSlots(releases: ReleaseVolume[], through: number): TrendSlot[] {
    const byNumber = new Map<number, ReleaseVolume>();
    for (const release of releases) {
        if (release.number == null) continue;
        byNumber.set(release.number, release);
    }
    const max = Math.max(through, ...byNumber.keys(), 1);
    const halves = [...byNumber.keys()].filter((number) => !Number.isInteger(number)).sort((a, b) => a - b);
    const slots: TrendSlot[] = [];
    for (let number = 1; number <= max; number += 1) {
        slots.push({
            number,
            label: String(number),
            release: byNumber.get(number) ?? null,
        });
        for (const half of halves) {
            if (half > number && half < number + 1) {
                const release = byNumber.get(half);
                if (release) slots.push({ number: half, label: String(half), release });
            }
        }
    }
    return slots;
}

export function peakRelease(releases: ReleaseVolume[]): ReleaseVolume | null {
    return releases.reduce<ReleaseVolume | null>((best, release) => {
        if (!best || release.totalCases > best.totalCases) return release;
        return best;
    }, null);
}
