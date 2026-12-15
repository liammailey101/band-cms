import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { TextAreaField } from "@/admin/components/text-area-field";
import { Button } from "@/admin/ui/button";
import { planHasPlus, planHasPro, whatStopsOnStandard } from "@/billing/plan";
import { PLAN_NAMES, PLANS, PRO_STEPS_PER_MONTH } from "@/billing/pricing";
import { formatSiteDate, isoSiteDate } from "@/content/dates";
import { getDb } from "@/db/client";
import { platformErrorMessage } from "@/platform/platform-error";
import { requirePlatformOwnerScreen } from "@/platform/request-context";
import { siteForPlatform } from "@/platform/site-billing";
import { platformDomain } from "@/routing/platform-domain";

type Props = { params: Promise<{ id: string; siteId: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Site billing" };

/** A Platform owner makes a Site free until a date, or billed again, and sets its Plan (#271). */
export default async function SiteBillingPage({ params, searchParams }: Props) {
  await requirePlatformOwnerScreen();
  const { id, siteId } = await params;
  const query = await searchParams;
  const db = getDb();
  const site = await siteForPlatform(db, id, siteId);
  if (!site) notFound();
  const error = platformErrorMessage(query.error);
  const fieldError = (name: string) => (query.field === name ? error : null);
  const action = `/workspaces/${site.workspaceId}/sites/${site.id}/billing`;
  const back = `/workspaces/${site.workspaceId}`;
  const confirming = query.confirm === "standard" && planHasPlus(site.plan) && query.plan === "standard";

  if (confirming) {
    const features = await whatStopsOnStandard(db, site.id);
    const stops = planHasPro(site.plan) ? [{ feature: "Pro", stops: [`${PRO_STEPS_PER_MONTH} AI site creator steps a month`, "Priority support"] }, ...features] : features;
    return (
      <>
        <PageHeader title={`Move ${site.name} to Standard`} back={{ href: back, label: site.workspaceName }}>
          {`${PLAN_NAMES[site.plan]} features stop on this Site; nothing is deleted, and they come back if it returns to ${PLAN_NAMES[site.plan]}.`}
        </PageHeader>
        <SectionCard title="What will stop" className="max-w-2xl">
          <ul className="grid gap-3 text-sm">
            {stops.map((entry) => (
              <li key={entry.feature}>
                <span className="font-medium">{entry.feature}</span>
                <ul className="mt-1 list-disc pl-5">
                  {entry.stops.map((what) => (
                    <li key={what}>{what}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <form method="post" action={action}>
              <input type="hidden" name="plan" value="standard" />
              <input type="hidden" name="freeUntil" value={query.freeUntil ?? ""} />
              <input type="hidden" name="reason" value={query.reason ?? ""} />
              <input type="hidden" name="confirmedStandard" value="1" />
              <Button type="submit" autoFocus>
                Move to Standard
              </Button>
            </form>
            <Button asChild variant="ghost">
              <Link href={`/workspaces/${site.workspaceId}/sites/${site.id}`}>{`Keep ${PLAN_NAMES[site.plan]}`}</Link>
            </Button>
          </div>
        </SectionCard>
      </>
    );
  }

  return (
    <>
      <PageHeader title={site.name} back={{ href: back, label: site.workspaceName }}>
        {`${site.artistName} · ${site.subdomain}.${platformDomain()} · ${PLAN_NAMES[site.plan]}, ${site.freeUntil ? `free until ${formatSiteDate(site.freeUntil)}` : "billed"}`}
      </PageHeader>
      {query.saved ? <Notice className="mb-6">Saved. The Workspace&apos;s owners can see the change and your reason.</Notice> : null}
      <SectionCard title="Free period and Plan" className="max-w-xl">
        <FormError message={query.field ? null : error} />
        <form method="post" action={action} className="grid gap-4">
          <SelectField id="site-plan" name="plan" label="Plan" options={PLANS.map((plan) => ({ value: plan, label: PLAN_NAMES[plan] }))} defaultValue={site.plan} error={fieldError("plan")} />
          <Field
            id="site-freeUntil"
            name="freeUntil"
            type="date"
            label="Free until"
            hint="Leave empty to bill this Site as usual. A free Site isn't billed and doesn't count towards the Workspace's discount."
            defaultValue={site.freeUntil ? isoSiteDate(site.freeUntil) : ""}
            error={fieldError("freeUntil")}
          />
          <TextAreaField id="site-reason" name="reason" label="Reason" hint="The Workspace's owners see this with the change." maxLength={500} rows={3} error={fieldError("reason")} />
          <div>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </SectionCard>
    </>
  );
}
