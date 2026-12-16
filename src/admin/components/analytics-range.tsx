import Link from "next/link";
import { RANGE_PRESETS, type DayRange } from "../../analytics/reports";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { WhenInput } from "./when-input";

/**
 * The days an analytics screen covers: From and To dates, or a quick range. `keep` holds other query
 * values the screen should keep (such as its sort).
 */
export function AnalyticsRangeForm({ path, range, query, keep = {} }: { path: string; range: DayRange; query: { from?: string; days?: string }; keep?: Record<string, string> }) {
  const extra = new URLSearchParams(keep).toString();
  return (
    <form method="get" action={path} className="flex flex-wrap items-start gap-4" aria-label="Date range">
      {Object.entries(keep).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className="grid gap-2">
        <Label htmlFor="analytics-from">From</Label>
        <WhenInput id="analytics-from" name="from" type="date" defaultValue={range.from} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="analytics-to">To</Label>
        <WhenInput id="analytics-to" name="to" type="date" defaultValue={range.to} />
      </div>
      <Button type="submit" variant="secondary" className="mt-7">
        Show
      </Button>
      <nav aria-label="Quick ranges" className="mt-9 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {RANGE_PRESETS.map((preset) => (
          <Link
            key={preset.days}
            href={`${path}?days=${preset.days}${extra ? `&${extra}` : ""}`}
            aria-current={query.days === String(preset.days) || (!query.days && !query.from && preset.days === 28) ? "page" : undefined}
            className="underline underline-offset-4 aria-[current=page]:font-semibold aria-[current=page]:no-underline"
          >
            {preset.label}
          </Link>
        ))}
      </nav>
    </form>
  );
}
