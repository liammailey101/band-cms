import { PLUS_FEATURES, PRO_EXTRAS } from "@/billing/plan";
import { formatPounds, PLAN_NAMES, PLAN_PENCE_PER_SITE_MONTH, PLANS, type Plan } from "@/billing/pricing";
import { Badge } from "../ui/badge";

/** What each Plan gives a Site, in words for owners. */
export const PLAN_FEATURES: Record<Plan, string[]> = {
  standard: ["Pages, the Site frame and Detail layouts", "News, Gigs, Releases, galleries and Songs", "Fan club, mailing list and Enquiry forms", "Imports and Bandsintown"],
  plus: ["Everything in Standard", ...PLUS_FEATURES.map((feature) => feature.name)],
  pro: ["Everything in Plus", ...PRO_EXTRAS],
};

const CARD = "grid content-start gap-3 rounded-xl border bg-card p-4";

function CardName({ plan, current, nameId }: { plan: Plan; current: boolean; nameId?: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span id={nameId} className="font-heading text-lg font-semibold">
        {PLAN_NAMES[plan]}
      </span>
      {current ? <Badge variant="muted">Now</Badge> : null}
    </span>
  );
}

function CardDetails({ plan, id }: { plan: Plan; id?: string }) {
  return (
    <div id={id} className="grid gap-3">
      <p className="text-sm">
        <span className="text-2xl font-semibold">{formatPounds(PLAN_PENCE_PER_SITE_MONTH[plan])}</span> per Site a month, ex-VAT
      </p>
      <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
        {PLAN_FEATURES[plan].map((feature) => (
          <li key={feature}>{feature}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The three Plans side by side: price and what each gives. With `choose`, each card is a radio button
 * (one group: arrow keys move between them; a click anywhere on a card picks it), for picking a Site's Plan; `current` marks the Site's own.
 */
export function PlanCards({ current, choose }: { current?: Plan; choose?: { name: string; chosen: Plan; legend: string } }) {
  if (!choose) {
    return (
      <ul className="grid gap-3 md:grid-cols-3" aria-label="Plans">
        {PLANS.map((plan) => (
          <li key={plan} className={CARD}>
            <CardName plan={plan} current={plan === current} />
            <CardDetails plan={plan} />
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
          <div key={plan} className={`${CARD} relative has-[:checked]:border-primary has-[:checked]:ring-2 has-[:checked]:ring-primary/40 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50`}>
            {/* The label covers the whole card (its ::after), so a click anywhere picks the Plan; the price and features describe it. */}
            <label className="flex cursor-pointer flex-col gap-3 after:absolute after:inset-0 after:content-['']">
              <input
                type="radio"
                name={choose.name}
                value={plan}
                defaultChecked={plan === choose.chosen}
                aria-labelledby={`${choose.name}-${plan}-name`}
                aria-describedby={`${choose.name}-${plan}-details`}
                className="size-4 accent-primary"
              />
              <CardName plan={plan} current={plan === current} nameId={`${choose.name}-${plan}-name`} />
            </label>
            <CardDetails plan={plan} id={`${choose.name}-${plan}-details`} />
          </div>
        ))}
      </div>
    </fieldset>
  );
}
