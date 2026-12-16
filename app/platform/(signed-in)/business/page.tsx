import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { formatPounds, PLAN_NAMES, PLANS } from "@/billing/pricing";
import { formatSiteDate } from "@/content/dates";
import { getDb } from "@/db/client";
import { formatUsd, microUsdInPence, monthName } from "@/platform/ai-spend";
import { businessNumbers } from "@/platform/business-numbers";
import { requirePlatformOwnerScreen } from "@/platform/request-context";

export const metadata: Metadata = { title: "Business numbers" };

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-heading text-2xl font-semibold tabular-nums">{value}</dd>
      {note ? <dd className="text-sm text-muted-foreground">{note}</dd> : null}
    </div>
  );
}

/** Band CMS's own figures (#278), ex-VAT, from its billing records, with links to Stripe for invoices and payouts. Platform owners only. */
export default async function BusinessNumbersPage() {
  await requirePlatformOwnerScreen();
  const now = new Date();
  const n = await businessNumbers(getDb(), now);
  const months = [...n.history.map((h) => ({ label: monthName(h.month), pence: h.mrrPence })), { label: `${monthName(n.month)} (now)`, pence: n.mrr.mrrPence }];
  const largest = Math.max(1, ...months.map((m) => m.pence ?? 0));
  const billedTotal = PLANS.reduce((sum, plan) => sum + n.mrr.billed[plan], 0);
  const aiSpentPence = microUsdInPence(n.ai.spentMicroUsd);

  return (
    <>
      <PageHeader title="Business numbers">
        {"Ex-VAT, worked out from Band CMS's own billing records. Invoices and payouts are in Stripe: "}
        <a href="https://dashboard.stripe.com/invoices" target="_blank" rel="noreferrer" className="underline underline-offset-4">
          invoices<span className="sr-only"> (opens in a new tab)</span>
        </a>
        {", "}
        <a href="https://dashboard.stripe.com/payouts" target="_blank" rel="noreferrer" className="underline underline-offset-4">
          payouts<span className="sr-only"> (opens in a new tab)</span>
        </a>
        .
      </PageHeader>

      <dl className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Monthly recurring revenue" value={formatPounds(n.mrr.mrrPence)} note={`${n.mrr.payingWorkspaces} paying Workspace${n.mrr.payingWorkspaces === 1 ? "" : "s"}${n.mrr.customPriced ? `, and ${n.mrr.customPriced} on a custom price (not included)` : ""}`} />
        <Tile label={`One-off income, ${monthName(n.month)}`} value={formatPounds(n.oneOff.pence)} note={`${n.oneOff.creators} AI creator, ${n.oneOff.packs} step pack${n.oneOff.packs === 1 ? "" : "s"}`} />
        <Tile label={`AI spend, ${monthName(n.month)}`} value={formatUsd(n.ai.spentMicroUsd)} note={`about ${formatPounds(aiSpentPence)}, against ${formatPounds(n.oneOff.pence)} one-off income (${formatPounds(n.ai.incomePence)} with Pro's AI share)`} />
        <Tile label="Free Sites ending in 30 days" value={String(n.ending.length)} note={`${n.free.length} free Site${n.free.length === 1 ? "" : "s"} in all`} />
      </dl>

      <div className="grid gap-6">
        <SectionCard title="Monthly recurring revenue">
          <Table>
            <TableCaption className="sr-only">Monthly recurring revenue at the end of each of the last 12 months, and now</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="w-1/3">Month</TableHead>
                <TableHead scope="col">MRR</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map((m) => (
                <TableRow key={m.label}>
                  <TableHead scope="row" className="font-normal">
                    {m.label}
                  </TableHead>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="flex-1">{m.pence ? <div aria-hidden="true" className="h-3 rounded-r bg-primary" style={{ width: `${Math.max(1, (m.pence / largest) * 100)}%` }} /> : null}</div>
                      <span className="w-24 text-right tabular-nums">{m.pence === null ? <span className="text-muted-foreground">Not recorded</span> : formatPounds(m.pence)}</span>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-2 text-sm text-muted-foreground">Each month as it stood at its end, kept by the daily billing run. Yearly bills count as a twelfth.</p>
        </SectionCard>

        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="Billed Sites by Plan">
            <Table>
              <TableCaption className="sr-only">Billed Sites by Plan</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Plan</TableHead>
                  <TableHead scope="col" className="text-right">Sites</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {PLANS.map((plan) => (
                  <TableRow key={plan}>
                    <TableHead scope="row" className="font-normal">
                      {PLAN_NAMES[plan]}
                    </TableHead>
                    <TableCell className="text-right tabular-nums">{n.mrr.billed[plan]}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableHead scope="row">All</TableHead>
                  <TableCell className="text-right font-medium tabular-nums">{billedTotal}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </SectionCard>
          <SectionCard title={`Workspaces, ${monthName(n.month)}`}>
            <dl className="grid grid-cols-[1fr_auto] gap-y-2">
              <dt>New</dt>
              <dd className="text-right tabular-nums">{n.movements.made}</dd>
              <dt>Suspended</dt>
              <dd className="text-right tabular-nums">{n.movements.suspended}</dd>
              <dt>Closed</dt>
              <dd className="text-right tabular-nums">{n.movements.closed}</dd>
            </dl>
          </SectionCard>
        </div>

        <SectionCard title="Free Sites">
          {n.free.length === 0 ? (
            <p>None.</p>
          ) : (
            <Table>
              <TableCaption className="sr-only">Free Sites, soonest ending first</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Site</TableHead>
                  <TableHead scope="col">Workspace</TableHead>
                  <TableHead scope="col">Plan</TableHead>
                  <TableHead scope="col">Free until</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {n.free.map((s) => {
                  const soon = n.ending.some((e) => e.siteId === s.siteId);
                  return (
                    <TableRow key={s.siteId}>
                      <TableCell>
                        <Link href={`/workspaces/${s.workspaceId}/sites/${s.siteId}`} className="underline underline-offset-4">
                          {`${s.artistName}: ${s.siteName}`}
                        </Link>
                      </TableCell>
                      <TableCell>{s.workspaceName}</TableCell>
                      <TableCell>{PLAN_NAMES[s.plan]}</TableCell>
                      <TableCell className={soon ? "font-medium" : undefined}>{`${s.freeUntil ? formatSiteDate(s.freeUntil) : ""}${soon ? " (within 30 days)" : ""}`}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </SectionCard>
      </div>
    </>
  );
}
