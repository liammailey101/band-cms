/** A tidy top for a chart's scale: 1, 2 or 5 times a power of ten, at least `value` (and at least 1). */
export function niceCeiling(value: number) {
  if (value <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((step) => step * power).find((step) => step >= value)!;
}

const WIDTH = 720;
const HEIGHT = 200;
const LEFT = 40;
const BOTTOM = 24;
const TOP = 8;
const GAP = 2;

/**
 * One measure per day as thin bars on a recessive grid (a server-drawn SVG, no script). Each bar names
 * its day and value on hover; screen readers get `summary`, and the screen beside it gives the same
 * numbers as a table.
 */
export function DailyBarChart({ days, summary, label }: { days: { day: string; value: number; dayLabel: string }[]; summary: string; label: string }) {
  const top = niceCeiling(Math.max(0, ...days.map((d) => d.value)));
  const plotWidth = WIDTH - LEFT;
  const plotHeight = HEIGHT - TOP - BOTTOM;
  const slot = plotWidth / Math.max(days.length, 1);
  const barWidth = Math.max(slot - GAP, 1);
  const radius = Math.min(4, barWidth / 2);
  const y = (value: number) => TOP + plotHeight - (value / top) * plotHeight;
  const ticks = [0, top / 2, top];

  return (
    <figure className="grid gap-2">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="img" aria-label={summary}>
        {ticks.map((tick) => (
          <g key={tick} aria-hidden="true">
            <line x1={LEFT} x2={WIDTH} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeWidth={1} />
            <text x={LEFT - 6} y={y(tick)} dy="0.35em" textAnchor="end" className="fill-muted-foreground text-[11px]">
              {Number.isInteger(tick) ? tick.toLocaleString("en-GB") : ""}
            </text>
          </g>
        ))}
        {days.map((d, index) => {
          const height = (d.value / top) * plotHeight;
          const x = LEFT + index * slot + GAP / 2;
          return (
            <g key={d.day}>
              <title>{`${d.dayLabel}: ${d.value.toLocaleString("en-GB")} ${label}`}</title>
              {/* A taller, invisible target than the bar itself, so short bars are easy to hover. */}
              <rect x={x} y={TOP} width={barWidth} height={plotHeight} fill="transparent" />
              {d.value > 0 ? (
                <path
                  d={`M${x},${y(0)} V${y(d.value) + Math.min(radius, height)} q0,${-Math.min(radius, height)} ${radius},${-Math.min(radius, height)} H${x + barWidth - radius} q${radius},0 ${radius},${Math.min(radius, height)} V${y(0)} Z`}
                  className="fill-primary"
                />
              ) : null}
            </g>
          );
        })}
        {days.length > 0 ? (
          <g aria-hidden="true" className="fill-muted-foreground text-[11px]">
            <text x={LEFT} y={HEIGHT - 6}>
              {days[0].dayLabel}
            </text>
            <text x={WIDTH} y={HEIGHT - 6} textAnchor="end">
              {days.at(-1)!.dayLabel}
            </text>
          </g>
        ) : null}
      </svg>
    </figure>
  );
}
