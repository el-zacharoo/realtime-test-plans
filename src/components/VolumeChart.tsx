import { useId, useState } from "react";
import { formatNzDate, type TrendSlot } from "../lib/volume";

interface VolumeChartProps {
    slots: TrendSlot[];
    selectedId: number | null;
    onSelect: (id: number) => void;
}

const SLOT = 34;
const PAD_L = 52;
const PAD_R = 16;
const PAD_T = 28;
const PAD_B = 58;

function axis(maxValue: number): { top: number; ticks: number[] } {
    const step = maxValue <= 20 ? 5 : maxValue <= 80 ? 10 : maxValue <= 200 ? 50 : 100;
    const top = Math.max(step, Math.ceil(maxValue / step) * step);
    const ticks: number[] = [];
    for (let value = 0; value <= top; value += step) ticks.push(value);
    return { top, ticks };
}

export function VolumeChart({ slots, selectedId, onSelect }: VolumeChartProps) {
    const titleId = useId();
    const [hover, setHover] = useState<string | null>(null);
    const maxValue = Math.max(1, ...slots.map((slot) => slot.release?.totalCases ?? 0));
    const { top, ticks } = axis(maxValue);
    const plotH = 260;
    const width = PAD_L + PAD_R + slots.length * SLOT;
    const height = PAD_T + plotH + PAD_B;
    const yOf = (value: number) => PAD_T + plotH - (value / top) * plotH;
    const baseline = PAD_T + plotH;

    let drawing = false;
    const line = slots
        .map((slot, index) => {
            if (!slot.release) {
                drawing = false;
                return "";
            }
            const x = PAD_L + index * SLOT + SLOT / 2;
            const command = drawing ? "L" : "M";
            drawing = true;
            return `${command}${x.toFixed(1)},${yOf(slot.release.totalCases).toFixed(1)}`;
        })
        .filter(Boolean)
        .join(" ");

    const described = slots
        .filter((slot) => slot.release)
        .map((slot) => `Release ${slot.label}: ${slot.release?.totalCases ?? 0}`)
        .join(", ");

    return (
        <div className="chart-scroll">
            <svg
                className="chart"
                width={width}
                height={height}
                viewBox={`0 0 ${width} ${height}`}
                role="group"
                aria-labelledby={titleId}>
                <title id={titleId}>Test cases by release. {described}</title>
                {ticks.map((tick) => {
                    const y = yOf(tick);
                    return (
                        <g key={tick}>
                            <line className="grid" x1={PAD_L} x2={width - PAD_R} y1={y} y2={y} />
                            <text className="tick" x={PAD_L - 8} y={y + 4} textAnchor="end">
                                {tick}
                            </text>
                        </g>
                    );
                })}
                <text className="axis-title" x={16} y={PAD_T + plotH / 2} transform={`rotate(-90 16 ${PAD_T + plotH / 2})`}>
                    Test cases
                </text>
                {slots.map((slot, index) => {
                    const x = PAD_L + index * SLOT;
                    const release = slot.release;
                    const total = release?.totalCases ?? 0;
                    const barH = release && total > 0 ? Math.max(2, (total / top) * plotH) : 0;
                    const selected = release?.id === selectedId;
                    const hot = hover === slot.label;
                    return (
                        <g key={slot.label} data-release={slot.label}>
                            {selected ? (
                                <rect className="slot-wash" x={x + 2} y={PAD_T} width={SLOT - 4} height={plotH} rx={4} />
                            ) : null}
                            {release ? (
                                <g
                                    className="bar-hit"
                                    tabIndex={0}
                                    role="button"
                                    aria-label={`Release ${slot.label}, ${total} test cases${formatNzDate(release.lastRunAt) ? `, last run ${formatNzDate(release.lastRunAt)}` : ", not run"}`}
                                    aria-pressed={selected}
                                    onClick={() => onSelect(release.id)}
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter" || event.key === " ") {
                                            event.preventDefault();
                                            onSelect(release.id);
                                        }
                                    }}
                                    onMouseEnter={() => setHover(slot.label)}
                                    onMouseLeave={() => setHover(null)}
                                    onFocus={() => setHover(slot.label)}
                                    onBlur={() => setHover(null)}>
                                    <rect className="hit" x={x} y={PAD_T} width={SLOT} height={plotH} />
                                    <rect
                                        className={selected || hot ? "bar active" : "bar"}
                                        x={x + 8}
                                        y={baseline - barH}
                                        width={SLOT - 16}
                                        height={barH}
                                        rx={3}
                                    />
                                    {(selected || hot) && total > 0 ? (
                                        <text className="bar-value" x={x + SLOT / 2} y={baseline - barH - 6} textAnchor="middle">
                                            {total}
                                        </text>
                                    ) : null}
                                </g>
                            ) : null}
                            <text
                                className={release ? "xlabel" : "xlabel missing"}
                                x={x + SLOT / 2}
                                y={baseline + 14}
                                textAnchor="end"
                                transform={`rotate(-55 ${x + SLOT / 2} ${baseline + 14})`}>
                                {slot.label}
                            </text>
                        </g>
                    );
                })}
                <path className="trend" d={line} />
                {slots.map((slot, index) => {
                    if (!slot.release) return null;
                    const x = PAD_L + index * SLOT + SLOT / 2;
                    return (
                        <circle
                            key={`${slot.label}-dot`}
                            className="trend-dot"
                            cx={x}
                            cy={yOf(slot.release.totalCases)}
                            r={slot.release.id === selectedId ? 4 : 2.5}
                        />
                    );
                })}
                <text className="axis-title x" x={PAD_L + (slots.length * SLOT) / 2} y={height - 6} textAnchor="middle">
                    Release
                </text>
            </svg>
        </div>
    );
}
