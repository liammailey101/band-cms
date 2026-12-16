/** A tidy top for a chart's scale: 1, 2 or 5 times a power of ten, at least `value` (and at least 1). */
export function niceCeiling(value: number) {
  if (value <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((step) => step * power).find((step) => step >= value)!;
}

const WIDTH = 680;
/** The plot's height in px: the chart draws at this height whatever its width. */
const HEIGHT = 176;
const TOP_MARGIN = 8;
const GAP = 2;

/**
 * One measure per day as thin bars on a recessive grid (a server-drawn SVG, no script). Each bar names
 * its day and value on hover; screen readers get `summary`, and the screen beside it gives the same
 * numbers as a table. The bars stretch to the width; the scale and the first and last day are HTML
 * text beside and under them, so they stay at 13px on any screen.
 */
export function DailyBarChart({ days, summary, label }: { days: { day: string; value: number; dayLabel: string }[]; summary: string; label: string }) {
  const top = niceCeiling(Math.max(0, ...days.map((d) => d.value)));
  const plotHeight = HEIGHT - TOP_MARGIN;
  const slot = WIDTH / Math.max(days.length, 1);
  const barWidth = Math.max(slot - GAP, 1);
  const radius = Math.min(4, barWidth / 2);
  const y = (value: number) => TOP_MARGIN + plotHeight - (value / top) * plotHeight;
  const ticks = [0, top / 2, top];

  return (
    <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] text-[13px] text-muted-foreground">
      <div aria-hidden="true" className="relative" style={{ height: HEIGHT }}>
        {ticks.map((tick) =>
          Number.isInteger(tick) ? (
            <span key={tick} className="absolute right-2 -translate-y-1/2 leading-none tabular-nums" style={{ top: y(tick) }}>
              {tick.toLocaleString("en-GB")}
            </span>
          ) : null,
        )}
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="w-full" style={{ height: HEIGHT }} role="img" aria-label={summary}>
        {ticks.map((tick) => (
          <line key={tick} aria-hidden="true" x1={0} x2={WIDTH} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        {days.map((d, index) => {
          const height = (d.value / top) * plotHeight;
          const x = index * slot + GAP / 2;
          return (
            <g key={d.day}>
              <title>{`${d.dayLabel}: ${d.value.toLocaleString("en-GB")} ${label}`}</title>
              {/* A taller, invisible target than the bar itself, so short bars are easy to hover. */}
              <rect x={x} y={TOP_MARGIN} width={barWidth} height={plotHeight} fill="transparent" />
              {d.value > 0 ? (
                <path
                  d={`M${x},${y(0)} V${y(d.value) + Math.min(radius, height)} q0,${-Math.min(radius, height)} ${radius},${-Math.min(radius, height)} H${x + barWidth - radius} q${radius},0 ${radius},${Math.min(radius, height)} V${y(0)} Z`}
                  className="fill-primary"
                />
              ) : null}
            </g>
          );
        })}
      </svg>
      {days.length > 0 ? (
        <div aria-hidden="true" className="col-start-2 mt-1.5 flex justify-between gap-4">
          <span>{days[0].dayLabel}</span>
          <span>{days.at(-1)!.dayLabel}</span>
        </div>
      ) : null}
    </div>
  );
}
