import { PLUS_FEATURES } from "@/billing/plan";
import { formatPounds, PLAN_NAMES, PLAN_PENCE_PER_SITE_MONTH, PLANS, PRO_STEPS_PER_MONTH, type Plan } from "@/billing/pricing";
import { Badge } from "../ui/badge";

/** What each Plan gives a Site, in words for owners. */
export const PLAN_FEATURES: Record<Plan, string[]> = {
  standard: ["Pages, the Site frame and Detail layouts", "News, Gigs, Releases, galleries and Songs", "Fan club, mailing list and Enquiry forms", "Imports and Bandsintown"],
  plus: ["Everything in Standard", ...PLUS_FEATURES.map((feature) => feature.name)],
  pro: ["Everything in Plus", `${PRO_STEPS_PER_MONTH} AI site creator steps a month`, "Priority support"],
};

/** Each Plan's own extras over Standard, cumulative: what a Site gains or loses moving between them. */
const EXTRAS: Record<Plan, string[]> = {
  standard: [],
  plus: PLUS_FEATURES.map((feature) => feature.name),
  pro: [...PLUS_FEATURES.map((feature) => feature.name), `${PRO_STEPS_PER_MONTH} AI site creator steps a month`, "Priority support"],
};

/** What a Site gains (`starts`) and loses (`stops`) moving from one Plan to another. */
export function planChange(from: Plan, to: Plan) {
  return { starts: EXTRAS[to].filter((extra) => !EXTRAS[from].includes(extra)), stops: EXTRAS[from].filter((extra) => !EXTRAS[to].includes(extra)) };
}

const CARD = "grid content-start gap-3 rounded-xl border bg-card p-4";

function CardBody({ plan, current, nameId }: { plan: Plan; current: boolean; nameId?: string }) {
  return (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <span id={nameId} className="font-heading text-lg font-semibold">
          {PLAN_NAMES[plan]}
        </span>
        {current ? <Badge variant="muted">Now</Badge> : null}
      </span>
      <span className="text-sm">
        <span className="text-2xl font-semibold">{formatPounds(PLAN_PENCE_PER_SITE_MONTH[plan])}</span> per Site a month, ex-VAT
      </span>
      <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
        {PLAN_FEATURES[plan].map((feature) => (
          <li key={feature}>{feature}</li>
        ))}
      </ul>
    </>
  );
}

/**
 * The three Plans side by side: price and what each gives. With `choose`, each card is a radio button
 * (one group: arrow keys move between them), for picking a Site's Plan; `current` marks the Site's own.
 */
export function PlanCards({ current, choose }: { current?: Plan; choose?: { name: string; chosen: Plan; legend: string } }) {
  if (!choose) {
    return (
      <ul className="grid gap-3 md:grid-cols-3" aria-label="Plans">
        {PLANS.map((plan) => (
          <li key={plan} className={CARD}>
            <CardBody plan={plan} current={plan === current} />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-base font-semibold">{choose.legend}</legend>
      <div className="grid gap-3 md:grid-cols-3">
        {PLANS.map((plan) => (
          <label key={plan} className={`${CARD} cursor-pointer has-[:checked]:border-primary has-[:checked]:ring-2 has-[:checked]:ring-primary/40 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50`}>
            <input
              type="radio"
              name={choose.name}
              value={plan}
              defaultChecked={plan === choose.chosen}
              aria-labelledby={`${choose.name}-${plan}-name`}
              className="size-4 accent-primary"
            />
            <CardBody plan={plan} current={plan === current} nameId={`${choose.name}-${plan}-name`} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
