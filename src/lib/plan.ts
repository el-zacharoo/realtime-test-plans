export const PROJECT = "RealTime";
export const PLAN_ID = 189149;
export const RELEASES_SUITE_ID = 308146;
export const THROUGH_RELEASE = 38;

export function adoOrg(): string {
    return import.meta.env.VITE_ADO_ORG || "aucklandtransport";
}

export function suiteUrl(suiteId: number): string {
    const org = adoOrg();
    return `https://${org}.visualstudio.com/${encodeURIComponent(PROJECT)}/_testPlans/execute?planId=${PLAN_ID}&suiteId=${suiteId}`;
}
