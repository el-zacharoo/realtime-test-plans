import { useEffect, useRef, useState } from "react";
import { AuthError, isAbort, loadManualTestVolume } from "./api/ado";
import { destroySession, fetchSession } from "./api/session";
import { ConnectScreen } from "./components/ConnectScreen";
import { OutcomeChart } from "./components/OutcomeChart";
import { ReleaseTable } from "./components/ReleaseTable";
import { SuiteTree } from "./components/SuiteTree";
import { VolumeChart } from "./components/VolumeChart";
import { suiteUrl } from "./lib/plan";
import {
    formatNzDate,
    formatRun,
    latestRelease,
    peakRelease,
    testLabel,
    type ManualTestVolume,
    type ReleaseVolume,
    type SuiteNode,
} from "./lib/volume";

type Gate = "checking" | "out" | "in";

function missingLabel(labels: string[]): string | null {
    if (!labels.length) return null;
    if (labels.length === 1) return `Release ${labels[0]} is not in this suite.`;
    const head = labels.slice(0, -1).map((label) => `release ${label}`);
    return `${head.join(", ").replace(/^./, (c) => c.toUpperCase())} and release ${labels[labels.length - 1]} are not in this suite.`;
}

export default function App() {
    const [gate, setGate] = useState<Gate>("checking");
    const [connectError, setConnectError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        fetchSession()
            .then((session) => {
                if (!cancelled) setGate(session.connected ? "in" : "out");
            })
            .catch(() => {
                if (!cancelled) setGate("out");
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const disconnect = async () => {
        await destroySession();
        setConnectError(null);
        setGate("out");
    };

    if (gate === "checking") {
        return (
            <main className="gate">
                <p className="muted">Checking the Azure DevOps session…</p>
            </main>
        );
    }

    if (gate === "out") {
        return (
            <ConnectScreen
                error={connectError}
                onConnected={() => {
                    setConnectError(null);
                    setGate("in");
                }}
            />
        );
    }

    return (
        <Dashboard
            onDisconnect={() => void disconnect()}
            onAuthError={(message) => {
                void destroySession();
                setConnectError(message);
                setGate("out");
            }}
        />
    );
}

function Dashboard({
    onDisconnect,
    onAuthError,
}: {
    onDisconnect: () => void;
    onAuthError: (message: string) => void;
}) {
    const [attempt, setAttempt] = useState(0);
    const [read, setRead] = useState(0);
    const [data, setData] = useState<ManualTestVolume | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [groupId, setGroupId] = useState<number | null>(null);
    const outcomesRef = useRef<HTMLDivElement>(null);
    const revealOutcomes = useRef(false);
    const onAuthErrorRef = useRef(onAuthError);
    onAuthErrorRef.current = onAuthError;

    useEffect(() => {
        const controller = new AbortController();
        setData(null);
        setError(null);
        setRead(0);
        loadManualTestVolume(controller.signal, setRead)
            .then((volume) => {
                if (controller.signal.aborted) return;
                setData(volume);
                const initial = latestRelease(volume.releases)?.id ?? volume.otherSuites[0]?.id ?? null;
                setSelectedId(initial);
                setGroupId(initial);
            })
            .catch((err: unknown) => {
                if (controller.signal.aborted || isAbort(err)) return;
                if (err instanceof AuthError) {
                    onAuthErrorRef.current(err.message);
                    return;
                }
                setError(err instanceof Error ? err.message : "Couldn't load the test plan.");
            });
        return () => controller.abort();
    }, [attempt]);

    const selected = findRelease(data, selectedId);
    const group = selected ? findSuite(selected.tree, groupId) ?? selected.tree : null;
    const updated = formatNzDate(data?.updatedAt ?? null);
    const groupRun = group && data ? formatRun(group.outcome, group.lastRunAt, data.runsKnown) : null;
    const groupLabel =
        group && selected
            ? group.id !== selected.id
                ? group.title
                : selected.number != null
                  ? `Release ${selected.number}`
                  : selected.title
            : "";
    const chooseRelease = (id: number) => {
        revealOutcomes.current = true;
        setSelectedId(id);
        setGroupId(id);
    };
    const chooseGroup = (id: number) => {
        revealOutcomes.current = true;
        setGroupId(id);
    };

    useEffect(() => {
        if (!revealOutcomes.current) return;
        revealOutcomes.current = false;
        outcomesRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, [selectedId, groupId]);
    const peak = data ? peakRelease(data.releases) : null;
    const latest = data ? latestRelease(data.releases) : null;
    const missing = data ? missingLabel(data.slots.filter((slot) => !slot.release).map((slot) => slot.label)) : null;

    return (
        <main className="page">
            <header className="top">
                <div>
                    <p className="eyebrow">RealTime · manual tests</p>
                    <h1>Test cases by release</h1>
                    <p className="lede">
                        Volume in the {data?.suiteTitle ?? "Realtime Releases"} suite
                        {data ? ` of ${data.planTitle}` : ""}, through release 38.
                    </p>
                </div>
                <div className="top-actions">
                    {data ? (
                        <a className="text-link" href={suiteUrl(data.suiteId)} target="_blank" rel="noreferrer">
                            Open suite in Azure DevOps
                        </a>
                    ) : null}
                    <button type="button" className="ghost" onClick={onDisconnect}>
                        Disconnect
                    </button>
                </div>
            </header>

            {error ? (
                <section className="card">
                    <p className="alert" role="alert">
                        {error}
                    </p>
                    <button type="button" className="primary" onClick={() => setAttempt((value) => value + 1)}>
                        Try again
                    </button>
                </section>
            ) : null}

            {!data && !error ? (
                <section className="card loading" aria-live="polite">
                    <p>Reading test suites from Azure DevOps…</p>
                    <p className="muted">{read > 0 ? `${read.toLocaleString("en-NZ")} suites read` : "Starting with the Realtime Releases suite"}</p>
                    <div className="bar-track" aria-hidden>
                        <div className="bar-indeterminate" />
                    </div>
                </section>
            ) : null}

            {data && selected ? (
                <>
                    <section className="stats" aria-label="Summary">
                        <Stat value={data.distinctCases.toLocaleString("en-NZ")} label="Distinct test cases in the suite" />
                        <Stat value={String(data.releases.length)} label="Numbered releases" />
                        <Stat
                            value={peak ? peak.totalCases.toLocaleString("en-NZ") : "—"}
                            label={peak ? `Peak · release ${peak.number}` : "Peak"}
                        />
                        <Stat
                            value={latest ? latest.totalCases.toLocaleString("en-NZ") : "—"}
                            label={latest ? `Latest · release ${latest.number}` : "Latest"}
                        />
                    </section>

                    <section className="card">
                        <div className="section-head">
                            <h2>Trend through release {data.slots[data.slots.length - 1]?.label ?? "38"}</h2>
                            <p className="note">
                                Each bar is the distinct test cases currently in that release. The line follows the same
                                totals. A test case copied into a later release is counted again there, so the bars are
                                not a running total.
                                {missing ? ` ${missing}` : ""}
                                {updated ? ` Suite last updated ${updated}.` : ""}
                            </p>
                        </div>
                        <VolumeChart slots={data.slots} selectedId={selectedId} onSelect={chooseRelease} />
                        <div className="outcomes-panel" ref={outcomesRef}>
                            <h2>
                                Outcomes
                                <span className="quiet"> · {groupLabel}</span>
                                {groupRun ? <span className={groupRun.className}> · {groupRun.text}</span> : null}
                            </h2>
                            {data.runsKnown && group ? (
                                <OutcomeChart counts={group.counts} title={groupLabel} />
                            ) : (
                                <p className="note">Outcome counts need Test Management (Read) on the token.</p>
                            )}
                        </div>
                        <p className="source">
                            Source: Azure DevOps · {data.planTitle} · {data.suiteTitle} · test plan {data.planId}
                        </p>
                    </section>

                    {data.otherSuites.length > 0 ? (
                        <section className="card">
                            <h2>In the suite, outside a numbered release</h2>
                            <ul className="other-list">
                                {data.otherSuites.map((suite) => {
                                    const lastRun = formatNzDate(suite.lastRunAt);
                                    return (
                                    <li key={suite.id}>
                                        <button
                                            type="button"
                                            className={suite.id === selectedId ? "other selected" : "other"}
                                            aria-pressed={suite.id === selectedId}
                                            onClick={() => chooseRelease(suite.id)}>
                                            <span>{suite.title}</span>
                                            <strong>{testLabel(suite.totalCases)}</strong>
                                            <span className="rel-title">{lastRun ? `Last run ${lastRun}` : data.runsKnown ? "Not run" : "Last run unavailable"}</span>
                                        </button>
                                    </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ) : null}

                    <section className="card">
                        <div className="section-head">
                            <h2>
                                {groupLabel}
                                <span className="quiet"> · {testLabel(group?.totalCases ?? selected.totalCases)}</span>
                            </h2>
                            <a href={suiteUrl(selected.id)} target="_blank" rel="noreferrer">
                                Open this suite
                            </a>
                        </div>
                        {selected.number != null && selected.title !== `Release ${selected.number}` ? (
                            <p className="note">{selected.title}</p>
                        ) : null}
                        <SuiteTree
                            node={selected.tree}
                            runsKnown={data.runsKnown}
                            selectedId={group?.id ?? selected.id}
                            onSelect={chooseGroup}
                        />
                    </section>

                    <section className="card">
                        <div className="section-head">
                            <h2>All releases</h2>
                            <p className="note">
                                Folder columns count test cases under the suite directly inside the release:
                                pre-production, integration, test environment, or anything else. The total is distinct
                                across those folders. Last run is the most recent completed result in that release.
                            </p>
                        </div>
                        <ReleaseTable slots={data.slots} runsKnown={data.runsKnown} selectedId={selectedId} onSelect={chooseRelease} />
                    </section>
                </>
            ) : null}
        </main>
    );
}

function findSuite(node: SuiteNode, id: number | null): SuiteNode | null {
    if (id == null) return null;
    if (node.id === id) return node;
    for (const child of node.children) {
        const found = findSuite(child, id);
        if (found) return found;
    }
    return null;
}

function findRelease(data: ManualTestVolume | null, id: number | null): ReleaseVolume | null {
    if (!data || id == null) return null;
    return data.releases.find((release) => release.id === id) ?? data.otherSuites.find((release) => release.id === id) ?? null;
}

function Stat({ value, label }: { value: string; label: string }) {
    return (
        <div className="stat">
            <p className="stat-value">{value}</p>
            <p className="stat-label">{label}</p>
        </div>
    );
}
