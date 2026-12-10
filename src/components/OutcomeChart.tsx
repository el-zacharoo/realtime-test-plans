import { outcomeSlices, type OutcomeCounts } from "../lib/volume";

interface OutcomeChartProps {
    counts: OutcomeCounts;
    title: string;
}

const CX = 100;
const CY = 100;
const RADIUS = 72;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function share(count: number, total: number): string {
    const value = (count / total) * 100;
    if (value > 0 && value < 1) return "<1%";
    return `${Math.round(value)}%`;
}

export function OutcomeChart({ counts, title }: OutcomeChartProps) {
    const slices = outcomeSlices(counts);
    const total = slices.reduce((sum, slice) => sum + slice.count, 0);
    const described = slices.map((slice) => `${slice.label} ${slice.count.toLocaleString("en-NZ")}`).join(", ");
    const totalLabel = total.toLocaleString("en-NZ");

    if (!total) {
        return <p className="note">No test results are recorded in {title}.</p>;
    }

    let cursor = 0;
    const arcs = slices.map((slice) => {
        const sweep = (slice.count / total) * CIRCUMFERENCE;
        const gap = slices.length > 1 && sweep > 6 ? 2.5 : 0;
        const arc = { ...slice, length: Math.max(sweep - gap, sweep * 0.65), offset: -cursor };
        cursor += sweep;
        return arc;
    });

    return (
        <div className="outcomes">
            <svg className="doughnut" viewBox="0 0 200 200" role="img" aria-label={`${title} outcomes. ${described}.`}>
                <g transform={`rotate(-90 ${CX} ${CY})`}>
                    {arcs.map((arc) => (
                        <circle
                            key={arc.outcome}
                            className={`doughnut-seg ${arc.className}`}
                            cx={CX}
                            cy={CY}
                            r={RADIUS}
                            strokeDasharray={slices.length === 1 ? undefined : `${arc.length} ${CIRCUMFERENCE - arc.length}`}
                            strokeDashoffset={slices.length === 1 ? undefined : arc.offset}
                        >
                            <title>{`${arc.label}: ${arc.count.toLocaleString("en-NZ")}`}</title>
                        </circle>
                    ))}
                </g>
                <text className="doughnut-total" x={CX} y={96} textAnchor="middle" fontSize={totalLabel.length > 6 ? 22 : 28}>
                    {totalLabel}
                </text>
                <text className="doughnut-caption" x={CX} y={118} textAnchor="middle">
                    results
                </text>
            </svg>
            <ul className="doughnut-legend">
                {slices.map((slice) => (
                    <li key={slice.outcome}>
                        <span className={`doughnut-swatch ${slice.className}`} />
                        <span className={slice.className}>{slice.label}</span>
                        <span className="doughnut-count">{slice.count.toLocaleString("en-NZ")}</span>
                        <span className="doughnut-pct">{share(slice.count, total)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
