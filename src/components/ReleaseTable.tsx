import { suiteUrl } from "../lib/plan";
import { BUCKETS, formatRun, type TrendSlot } from "../lib/volume";

interface ReleaseTableProps {
    slots: TrendSlot[];
    runsKnown: boolean;
    selectedId: number | null;
    onSelect: (id: number) => void;
}

export function ReleaseTable({ slots, runsKnown, selectedId, onSelect }: ReleaseTableProps) {
    return (
        <div className="table-wrap">
            <table>
                <caption className="sr">Test cases in each Realtime release, from release 1 through the latest suite</caption>
                <thead>
                    <tr>
                        <th scope="col">Release</th>
                        <th scope="col" className="num">
                            Test cases
                        </th>
                        <th scope="col">Last run</th>
                        {BUCKETS.map((bucket) => (
                            <th key={bucket.key} scope="col" className="num">
                                {bucket.short}
                            </th>
                        ))}
                        <th scope="col" className="link-col">
                            <span className="sr">Azure DevOps</span>
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {slots.map((slot) => {
                        const release = slot.release;
                        const selected = release?.id === selectedId;
                        return (
                            <tr key={slot.label} data-release={slot.label} className={selected ? "selected" : undefined}>
                                <th scope="row">
                                    {release ? (
                                        <button
                                            type="button"
                                            className="row-button"
                                            aria-pressed={selected}
                                            onClick={() => onSelect(release.id)}>
                                            <span className="rel-num">{slot.label}</span>
                                            <span className="rel-title">{release.title}</span>
                                        </button>
                                    ) : (
                                        <span className="missing">
                                            <span className="rel-num">{slot.label}</span>
                                            <span className="rel-title">Not in this suite</span>
                                        </span>
                                    )}
                                </th>
                                <td className="num">{release ? release.totalCases.toLocaleString("en-NZ") : "—"}</td>
                                <td className={release ? formatRun(release.outcome, release.lastRunAt, runsKnown).className : undefined}>
                                    {release ? formatRun(release.outcome, release.lastRunAt, runsKnown).text : "—"}
                                </td>
                                {BUCKETS.map((bucket) => (
                                    <td key={bucket.key} className="num">
                                        {release ? release.buckets[bucket.key].toLocaleString("en-NZ") : "—"}
                                    </td>
                                ))}
                                <td className="link-col">
                                    {release ? (
                                        <a href={suiteUrl(release.id)} target="_blank" rel="noreferrer">
                                            Open
                                        </a>
                                    ) : null}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
