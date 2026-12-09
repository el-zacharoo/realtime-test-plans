import { THROUGH_RELEASE } from "./plan";
import type { Membership } from "./membership";

export type Bucket = "preProduction" | "integration" | "testEnvironment" | "other";

export const BUCKETS: { key: Bucket; label: string; short: string }[] = [
    { key: "preProduction", label: "Pre-production", short: "Pre-prod" },
    { key: "integration", label: "Integration", short: "Integration" },
    { key: "testEnvironment", label: "Test environment", short: "Test env" },
    { key: "other", label: "Other folders", short: "Other" },
];

export interface SuiteNode {
    id: number;
    title: string;
    directCases: number;
    totalCases: number;
    children: SuiteNode[];
}

export interface ReleaseVolume {
    id: number;
    title: string;
    number: number | null;
    totalCases: number;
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
    through?: number;
}): ManualTestVolume {
    const through = input.through ?? THROUGH_RELEASE;
    const membership = input.membership;
    const titles = input.titles;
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
            return { id, title, directCases: node.cases.length, totalCases: 0, children: [] };
        }
        stack.add(id);
        const children = node.suites.map((child) => buildTree(child, stack));
        stack.delete(id);
        return {
            id,
            title,
            directCases: node.cases.length,
            totalCases: caseSet(id, new Set()).size,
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
        return {
            id,
            title,
            number: releaseNumber(title),
            totalCases: caseSet(id, new Set()).size,
            buckets: bucketsFor(id),
            tree: buildTree(id, new Set()),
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
