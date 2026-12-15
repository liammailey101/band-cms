import type { Metadata } from "next";
import Link from "next/link";
import { Field, FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireOwner } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { billingForOwner } from "@/billing/billing";
import { KEPT_DAYS } from "@/billing/closing";
import { stripeGateway } from "@/billing/gateway";
import { BILLING_INTERVALS, PRO_STEPS_PER_MONTH, formatPounds, MAX_PRICED_SITES, PLAN_NAMES, PLAN_PENCE_PER_SITE_MONTH, PLANS, VOLUME_DISCOUNTS } from "@/billing/pricing";
import { NativeSelect, NativeSelectOption } from "@/admin/ui/native-select";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; added?: string; interval?: string; plan?: string; close?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Billing", await searchParams) };
}

/** Stripe's subscription statuses, in words. */
const STATUS_WORDS: Record<string, string> = {
  active: "Paid up",
  trialing: "Trial",
  incomplete: "Waiting for the first payment",
  incomplete_expired: "First payment failed",
  past_due: "Payment overdue",
  unpaid: "Unpaid",
  canceled: "Cancelled",
  paused: "Paused",
};

const day = (date: Date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

/** What the Workspace pays for its Sites, and its payment details. Workspace owners only. */
export default async function BillingScreen({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const { workspace } = await requireOwner(slug);
  const bill = await billingForOwner(getDb(), workspace.id);
  const configured = stripeGateway() !== null;
  // The billing period's problem links to its first choice.
  const problems = problemsFromQuery(query).map((problem) => (problem.field === "interval" ? { ...problem, id: `billing-${BILLING_INTERVALS[0]}` } : problem));
  const intervalError = problems.find((problem) => problem.field === "interval")?.message ?? null;
  const base = adminPath(slug, "/billing");
  const per = bill.account.interval === "year" ? "year" : "month";
  const status = bill.account.status ? (STATUS_WORDS[bill.account.status] ?? bill.account.status) : null;

  return (
    <>
      <PageHeader title="Billing">{status ? `Payment: ${status}.` : "No payment details yet."}</PageHeader>
      {query.added ? <Notice className="mb-6">Thanks. Your payment details are saved; Stripe will email each invoice.</Notice> : null}
      {query.interval ? <Notice className="mb-6">Billing period saved.</Notice> : null}
      {query.plan ? <Notice className="mb-6">Plan saved. The bill changes from today.</Notice> : null}
      {!configured ? <Notice className="mb-6">Billing isn&apos;t switched on yet, so nothing is charged. You can still see what your Sites will cost.</Notice> : null}
      <FormChecks idPrefix="billing" problems={problems}>

        <div className="grid gap-6">
          <SectionCard title="Your bill">
            {bill.quote.kind === "custom" ? (
              <p>{`You have ${bill.quote.sites} billed Sites. Above ${MAX_PRICED_SITES} we agree a price with you: get in touch and we'll set it up.`}</p>
            ) : (
              <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm">
                <dt>Billed Sites</dt>
                <dd className="text-right font-medium">{bill.quote.sites}</dd>
                {bill.quote.lines
                  .filter((line) => line.sites > 0)
                  .map((line) => (
                    <div key={line.plan} className="contents">
                      <dt>{`${PLAN_NAMES[line.plan]}: ${line.sites} ${line.sites === 1 ? "Site" : "Sites"} at ${formatPounds(line.perSitePence)} per ${per}`}</dt>
                      <dd className="text-right font-medium">{formatPounds(line.totalPence)}</dd>
                    </div>
                  ))}
                {bill.quote.discountPercent > 0 ? (
                  <>
                    <dt>Volume discount</dt>
                    <dd className="text-right font-medium">{`${bill.quote.discountPercent}% off`}</dd>
                  </>
                ) : null}
                <dt className="border-t pt-2 font-semibold">{`Total per ${per}, plus VAT`}</dt>
                <dd className="border-t pt-2 text-right text-base font-semibold">{formatPounds(bill.quote.totalPence)}</dd>
              </dl>
            )}
            <p className="max-w-prose text-sm text-muted-foreground">
              {`${formatPounds(PLAN_PENCE_PER_SITE_MONTH.standard)} per Site a month on Standard, ${formatPounds(PLAN_PENCE_PER_SITE_MONTH.plus)} on Plus (social posting, the audio player, Site analytics and more), ${formatPounds(PLAN_PENCE_PER_SITE_MONTH.pro)} on Pro (everything in Plus, ${PRO_STEPS_PER_MONTH} AI site creator steps a month and priority support), ex-VAT. Each Site has its own Plan. ${VOLUME_DISCOUNTS.slice()
                .reverse()
                .map((tier) => `${tier.percent}% off every Site from ${tier.fromSites} Sites`)
                .join(", ")}, counting every Plan. Paying yearly gives two months free. Adding or removing a Site, or changing its Plan, changes the bill from that day: the difference is charged or credited on your next invoice.`}
            </p>
          </SectionCard>

          <SectionCard title="Payment">
            <form method="post" action={`${base}/interval`} className="grid max-w-md gap-3">
              <fieldset data-invalid={intervalError ? "" : undefined} className={FIELD_GROUP}>
                <legend className="mb-1 text-sm font-medium">Pay</legend>
                {intervalError ? (
                  <p id="billing-interval-error" className="text-sm font-medium text-destructive">
                    {intervalError}
                  </p>
                ) : null}
                {BILLING_INTERVALS.map((interval) => (
                  <div key={interval} className="flex items-center gap-2">
                    <input
                      type="radio"
                      id={`billing-${interval}`}
                      name="interval"
                      value={interval}
                      defaultChecked={bill.account.interval === interval}
                      aria-invalid={intervalError ? true : undefined}
                      aria-describedby={intervalError ? "billing-interval-error" : undefined}
                      className="size-4 accent-primary"
                    />
                    <Label htmlFor={`billing-${interval}`}>{interval === "month" ? "Monthly" : "Yearly (two months free)"}</Label>
                  </div>
                ))}
              </fieldset>
              <Button type="submit" variant="secondary" className="justify-self-start">
                Save billing period
              </Button>
            </form>
            <div className="flex flex-wrap gap-3">
              {bill.account.hasPaymentDetails && bill.account.status !== "canceled" ? (
                <form method="post" action={`${base}/portal`}>
                  <Button type="submit">Manage payment details and invoices</Button>
                </form>
              ) : (
                <form method="post" action={`${base}/checkout`}>
                  <Button type="submit" disabled={!configured || bill.quote.kind === "custom" || bill.billedSites === 0}>
                    Add payment details
                  </Button>
                </form>
              )}
            </div>
            {bill.billedSites === 0 && bill.sites.length > 0 ? <p className="text-sm text-muted-foreground">None of your Sites are billed at the moment.</p> : null}
            <p className="text-sm text-muted-foreground">Payments are taken by Stripe; we never see your card details.</p>
          </SectionCard>

          <div id="sites" className="scroll-mt-6">
          <SectionCard title="Sites">
            {bill.sites.length === 0 ? (
              <p className="text-sm text-muted-foreground">No Sites yet, so nothing to pay.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Site</TableHead>
                    <TableHead scope="col">Artist</TableHead>
                    <TableHead scope="col">Billing</TableHead>
                    <TableHead scope="col">Plan</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bill.sites.map((site) => (
                    <TableRow key={site.id}>
                      <TableCell className="font-medium">{site.name}</TableCell>
                      <TableCell>{site.artistName}</TableCell>
                      <TableCell>{site.freeUntil ? <Badge variant="muted">{`Free until ${day(site.freeUntil)}`}</Badge> : "Billed"}</TableCell>
                      <TableCell>
                        <form method="post" action={`${base}/plan`} className="flex items-center gap-2">
                          <input type="hidden" name="site" value={site.id} />
                          <Label htmlFor={`plan-${site.id}`} className="sr-only">{`Plan for ${site.name}`}</Label>
                          <NativeSelect id={`plan-${site.id}`} name="plan" defaultValue={site.plan}>
                            {PLANS.map((plan) => (
                              <NativeSelectOption key={plan} value={plan}>
                                {PLAN_NAMES[plan]}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                          <Button type="submit" variant="secondary" size="sm" aria-label={`Save Plan for ${site.name}`}>
                            Save
                          </Button>
                        </form>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SectionCard>
          </div>

          <SectionCard title="Close this Workspace">
            <p className="max-w-prose">
              {`Closing takes every Site in this Workspace offline at once and stops billing at the end of the period you've paid for. Download your Artists' exports first: after ${KEPT_DAYS} days everything in it, Fans and media included, is deleted for good. Until then, Band CMS support can reopen it.`}
            </p>
            {query.close ? (
              <form method="post" action={`${base}/close`} className="grid max-w-md gap-3">
                <Field
                  id="billing-confirmName"
                  name="confirmName"
                  label={`Type ${workspace.name} to confirm`}
                  autoComplete="off"
                  required
                  error={problems.find((problem) => problem.field === "confirmName")?.message ?? null}
                  summarised
                />
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" variant="destructive">
                    Close Workspace for good
                  </Button>
                  <Button asChild variant="ghost">
                    <Link href={base}>Keep it open</Link>
                  </Button>
                </div>
              </form>
            ) : (
              <div>
                <Button asChild variant="destructive-outline">
                  <Link href={`${base}?close=1#billing-confirmName`}>Close this Workspace</Link>
                </Button>
              </div>
            )}
          </SectionCard>
        </div>
      </FormChecks>
    </>
  );
}
