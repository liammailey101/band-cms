import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { TextAreaField } from "@/admin/components/text-area-field";
import { WhenInput } from "@/admin/components/when-input";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { planHasPlus, stopsOnStandard } from "@/billing/plan";
import { isPlan, PLAN_NAMES, PLANS } from "@/billing/pricing";
import { formatSiteDate, isoSiteDate } from "@/content/dates";
import { getDb } from "@/db/client";
import { platformErrorMessage } from "@/platform/platform-error";
import { requirePlatformOwnerScreen } from "@/platform/request-context";
import { siteForPlatform } from "@/platform/site-billing";
import { platformDomain } from "@/routing/platform-domain";

type Props = { params: Promise<{ id: string; siteId: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Site billing" };

/**
 * A Platform owner makes a Site free until a date, or billed again, and sets
 * its Plan (#271). On Plus or Pro, what moving to Standard stops is shown
 * first, with a tick box to confirm it.
 */
export default async function SiteBillingPage({ params, searchParams }: Props) {
  await requirePlatformOwnerScreen();
  const { id, siteId } = await params;
  const query = await searchParams;
  const db = getDb();
  const site = await siteForPlatform(db, id, siteId);
  if (!site) notFound();
  const error = platformErrorMessage(query.error);
  const fieldError = (name: string) => (query.field === name ? error : null);
  const stops = planHasPlus(site.plan) ? await stopsOnStandard(db, site) : null;
  const plan = query.plan && isPlan(query.plan) ? query.plan : site.plan;
  const freeUntil = query.error ? (query.freeUntil ?? "") : site.freeUntil ? isoSiteDate(site.freeUntil) : "";
  const notice = query.saved ? "Saved. The Workspace's owners can see the change and your reason." : query.unchanged ? "Nothing changed, so nothing was saved or logged." : null;
  const dateError = fieldError("freeUntil");
  const confirmError = fieldError("confirmedStandard");

  return (
    <>
      <PageHeader title={site.name} back={{ href: `/workspaces/${site.workspaceId}`, label: site.workspaceName }}>
        {`${site.artistName} · ${site.subdomain}.${platformDomain()} · ${PLAN_NAMES[site.plan]}, ${site.freeUntil ? `free until ${formatSiteDate(site.freeUntil)}` : "billed"}`}
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <SectionCard title="Free period and Plan" className="max-w-2xl">
        <FormError message={query.field ? null : error} />
        <form method="post" action={`/workspaces/${site.workspaceId}/sites/${site.id}/billing`} className="grid gap-4">
          <SelectField id="site-plan" name="plan" label="Plan" options={PLANS.map((value) => ({ value, label: PLAN_NAMES[value] }))} defaultValue={plan} error={fieldError("plan")} />
          {stops ? (
            <div data-invalid={confirmError ? "" : undefined} className={FIELD_GROUP}>
              <p className="font-medium">{`If this Site moves to Standard`}</p>
              {stops.length === 0 ? (
                <p className="text-sm">{`It isn't using any ${PLAN_NAMES[site.plan]} features, so nothing visitors see will change.`}</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {stops.map((entry) => (
                    <li key={entry.feature}>
                      <span className="font-medium">{`${entry.feature} stops`}</span>
                      <ul className="mt-1 list-disc pl-5">
                        {entry.stops.map((what) => (
                          <li key={what}>{what}</li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-sm text-muted-foreground">Nothing is deleted; it all comes back if the Site returns to Plus or Pro.</p>
              {confirmError ? (
                <p id="site-confirmedStandard-error" className="text-sm font-medium text-destructive">
                  {confirmError}
                </p>
              ) : null}
              <div className="flex items-center gap-2">
                <input
                  id="site-confirmedStandard"
                  name="confirmedStandard"
                  value="yes"
                  type="checkbox"
                  className="size-4 accent-primary"
                  aria-describedby={confirmError ? "site-confirmedStandard-error" : undefined}
                  aria-invalid={confirmError ? true : undefined}
                  autoFocus={!!confirmError}
                />
                <Label htmlFor="site-confirmedStandard">I&apos;ve checked what stops if I choose Standard</Label>
              </div>
            </div>
          ) : null}
          <div data-invalid={dateError ? "" : undefined} className={FIELD_GROUP}>
            <Label htmlFor="site-freeUntil">Free until</Label>
            <p id="site-freeUntil-hint" className="text-sm text-muted-foreground">
              Leave empty to bill this Site as usual. A free Site isn&apos;t billed and doesn&apos;t count towards the Workspace&apos;s discount.
            </p>
            {dateError ? (
              <p id="site-freeUntil-error" className="text-sm font-medium text-destructive">
                {dateError}
              </p>
            ) : null}
            <WhenInput
              id="site-freeUntil"
              name="freeUntil"
              type="date"
              defaultValue={freeUntil}
              min={isoSiteDate(new Date(Date.now() + 86_400_000))}
              aria-describedby={[dateError ? "site-freeUntil-error" : "", "site-freeUntil-hint"].filter(Boolean).join(" ")}
              aria-invalid={dateError ? true : undefined}
              autoFocus={!!dateError}
            />
          </div>
          <TextAreaField id="site-reason" name="reason" label="Reason" hint="The Workspace's owners see this with the change." maxLength={500} rows={3} required focusOnError error={fieldError("reason")} />
          <div>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </SectionCard>
    </>
  );
}
