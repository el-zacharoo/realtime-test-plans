// Test suite membership is replayed from the work item field
// Microsoft.VSTS.TCM.TestSuiteAudit. Azure DevOps appends one line each time
// suites or test cases are added or removed. Replaying those lines yields the
// suite's current children. Configuration assignments are ignored.

export interface Membership {
    suites: number[];
    cases: number[];
}

function idsAfterColon(message: string): number[] {
    const colon = message.indexOf(":");
    const body = colon === -1 ? "" : message.slice(colon + 1);
    return [...body.matchAll(/\d+/g)].map((match) => Number(match[0]));
}

export function parseMembership(messages: string[]): Membership {
    const suites: number[] = [];
    const cases: number[] = [];
    const suiteIds = new Set<number>();
    const caseIds = new Set<number>();

    const add = (list: number[], seen: Set<number>, id: number) => {
        if (seen.has(id)) return;
        seen.add(id);
        list.push(id);
    };
    const remove = (list: number[], seen: Set<number>, id: number) => {
        if (!seen.delete(id)) return;
        const index = list.indexOf(id);
        if (index >= 0) list.splice(index, 1);
    };

    for (const raw of messages) {
        const message = raw.trim();
        if (message.startsWith("Added these test suites:")) {
            for (const id of idsAfterColon(message)) add(suites, suiteIds, id);
        } else if (message.startsWith("Removed these test suites:")) {
            for (const id of idsAfterColon(message)) remove(suites, suiteIds, id);
        } else if (message.startsWith("Added these test cases:")) {
            for (const id of idsAfterColon(message)) add(cases, caseIds, id);
        } else if (message.startsWith("Removed these test cases:")) {
            for (const id of idsAfterColon(message)) remove(cases, caseIds, id);
        }
    }

    return { suites, cases };
}
