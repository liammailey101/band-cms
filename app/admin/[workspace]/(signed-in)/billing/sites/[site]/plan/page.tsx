import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/admin/components/page-header";
import { PlanCards } from "@/admin/components/plan-cards";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireOwner } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { WorkspaceError } from "@/admin/workspace-error";
import { priceOfPlanChange } from "@/billing/billing";
import { planChange, siteForPlan, stopsOnStandard } from "@/billing/plan";
import { formatPounds, isPlan, PLAN_NAMES, type Quote } from "@/billing/pricing";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<{ plan?: string }>;
};

export const metadata: Metadata = { title: "Change a Site's Plan" };

/** A bill's total in words: "£12.00 a month", or the agreed price above the priced Sites. */
function totalOf(quote: Quote) {
  if (quote.kind === "custom") return "a price we agree with you";
  return `${formatPounds(quote.totalPence)} a ${quote.interval}, plus VAT`;
}

/**
 * Change one Site's Plan: the Plans as cards to choose from, then what starts or stops and the bill
 * before and after, to confirm. Nothing is deleted when features stop (CONTEXT.md: Plan). Workspace owners only.
 */
export default async function ChangePlanScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { workspace } = await requireOwner(slug);
  const db = getDb();
  const site = await siteForPlan(db, workspace.id, siteId).catch((error) => {
    if (error instanceof WorkspaceError) notFound();
    throw error;
  });
  const chosen = query.plan && isPlan(query.plan) ? query.plan : site.plan;
  const changing = chosen !== site.plan;
  const billing = adminPath(slug, "/billing");
  const here = adminPath(slug, `/billing/sites/${site.id}/plan`);
  const [price, inUse] = changing
    ? await Promise.all([priceOfPlanChange(db, workspace.id, site, chosen), chosen === "standard" ? stopsOnStandard(db, site) : Promise.resolve([])])
    : [null, []];
  const { starts, stops } = planChange(site.plan, chosen);

  return (
    <>
      <PageHeader title={`Change ${site.name}'s Plan`}>{`${site.artistName}. On ${PLAN_NAMES[site.plan]} now.`}</PageHeader>
      <form method="get" action={here} className="grid gap-4">
        <PlanCards current={site.plan} choose={{ name: "plan", chosen, legend: "Plan" }} />
        <Button type="submit" variant={changing ? "outline" : "default"} className="justify-self-start">
          See what changes
        </Button>
      </form>

      {changing && price ? (
        <SectionCard title={`Move to ${PLAN_NAMES[chosen]}`} headingId="change-title" className="mt-8 max-w-2xl">
          {starts.length > 0 ? (
            <div className="grid gap-1 text-sm">
              <p className="font-medium">What starts</p>
              <ul className="list-disc pl-5">
                {starts.map((what) => (
                  <li key={what}>{what}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {stops.length > 0 ? (
            <div className="grid gap-1 text-sm">
              <p className="font-medium">What stops</p>
              <ul className="list-disc pl-5">
                {stops.map((what) => (
                  <li key={what}>{what}</li>
                ))}
              </ul>
              {inUse.some((entry) => entry.feature !== "Pro") ? (
                <>
                  <p className="mt-2">This Site uses these now, and they stop showing; nothing is deleted, and they come back on a return:</p>
                  <ul className="list-disc pl-5">
                    {inUse.filter((entry) => entry.feature !== "Pro").flatMap((entry) => entry.stops.map((what) => <li key={`${entry.feature}-${what}`}>{`${entry.feature}: ${what}`}</li>))}
                  </ul>
                </>
              ) : null}
            </div>
          ) : null}
          <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
            <dt>Your bill now</dt>
            <dd className="text-right">{totalOf(price.before)}</dd>
            <dt className="font-semibold">After the change</dt>
            <dd className="text-right font-semibold">{totalOf(price.after)}</dd>
          </dl>
          <p className="text-sm text-muted-foreground">
            {price.siteCounts
              ? "The bill changes from today: the difference is charged or credited on your next invoice."
              : "This Site is free for now, so the bill doesn't change until its free period ends."}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <form method="post" action={`${billing}/plan`}>
              <input type="hidden" name="site" value={site.id} />
              <input type="hidden" name="plan" value={chosen} />
              <input type="hidden" name="confirm" value="1" />
              <Button type="submit">{`Move to ${PLAN_NAMES[chosen]}`}</Button>
            </form>
            <Button asChild variant="ghost">
              <Link href={`${billing}#sites`}>{`Keep ${PLAN_NAMES[site.plan]}`}</Link>
            </Button>
          </div>
        </SectionCard>
      ) : null}
    </>
  );
}
