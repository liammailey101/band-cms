import type { Metadata } from "next";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { TextAreaField } from "@/admin/components/text-area-field";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { formatPounds } from "@/billing/pricing";
import { getDb } from "@/db/client";
import { aiSettings, aiSpendFor, aiSpendMonths, costsMoreThanItBrings, formatUsd, microUsdInPence, monthFromKey, monthName, monthOf, USD_TO_GBP } from "@/platform/ai-spend";
import { platformErrorMessage } from "@/platform/platform-error";
import { requirePlatformOwnerScreen } from "@/platform/request-context";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "AI spend" };

/** What the AI site creator cost this month (or another), by Workspace and Site, beside what each paid for AI; the budget and the pause switch (#277). Platform owners only. */
export default async function AiSpendPage({ searchParams }: Props) {
  await requirePlatformOwnerScreen();
  const query = await searchParams;
  const db = getDb();
  const now = new Date();
  const month = monthFromKey(query.month) ?? monthOf(now);
  const [spend, months, settings] = await Promise.all([aiSpendFor(db, month), aiSpendMonths(db, now), aiSettings(db)]);
  const error = platformErrorMessage(query.error);
  const budgetError = query.form === "budget" ? error : null;
  const pauseError = query.form === "pause" ? error : null;
  const thisMonth = month.key === monthOf(now).key;
  const budgetUsed = settings.budgetUsd && thisMonth ? Math.round((spend.totalMicroUsd / (settings.budgetUsd * 1_000_000)) * 100) : null;
  const notice = query["budget-saved"] ? "Budget saved." : query.paused ? "AI site creator paused for everyone." : query.running ? "AI site creator running again for everyone." : null;

  return (
    <>
      <PageHeader title="AI spend">
        {`What the AI site creator's model calls cost, beside what each Workspace paid for AI. Spend is in US dollars, as Anthropic bills it; compared with income at $1 = £${USD_TO_GBP.toFixed(2)}.`}
      </PageHeader>
      {notice ? <Notice className="mb-6 max-w-3xl">{notice}</Notice> : null}
      {settings.pausedForAll ? (
        <div role="status" className="mb-6 max-w-3xl rounded-lg border border-l-4 border-destructive bg-card px-4 py-3">
          The AI site creator is paused for everyone.
        </div>
      ) : null}

      <form method="get" action="/ai-spend" className="mb-6 flex flex-wrap items-end gap-3">
        <SelectField id="spend-month" name="month" label="Month" defaultValue={month.key} options={months.map((m) => ({ value: m.key, label: monthName(m) }))} />
        <Button type="submit" variant="outline">
          Show
        </Button>
      </form>

      <dl className="mb-6 grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-4">
          <dt className="text-sm text-muted-foreground">{`Spent in ${monthName(month)}`}</dt>
          <dd className="font-heading text-2xl font-semibold tabular-nums">{formatUsd(spend.totalMicroUsd)}</dd>
          <dd className="text-sm text-muted-foreground">{`about ${formatPounds(microUsdInPence(spend.totalMicroUsd))}`}</dd>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <dt className="text-sm text-muted-foreground">AI income (ex-VAT)</dt>
          <dd className="font-heading text-2xl font-semibold tabular-nums">{formatPounds(spend.incomePence)}</dd>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <dt className="text-sm text-muted-foreground">Monthly budget</dt>
          <dd className="font-heading text-2xl font-semibold tabular-nums">{settings.budgetUsd ? formatUsd(settings.budgetUsd * 1_000_000) : "None"}</dd>
          {budgetUsed !== null ? <dd className="text-sm text-muted-foreground">{`${budgetUsed}% used`}</dd> : null}
        </div>
      </dl>

      <Table>
        <TableCaption className="sr-only">{`AI spend and income by Workspace and Site, ${monthName(month)}`}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Workspace or Site</TableHead>
            <TableHead scope="col" className="text-right">Model calls</TableHead>
            <TableHead scope="col" className="text-right">Spent</TableHead>
            <TableHead scope="col" className="text-right">Paid for AI</TableHead>
            <TableHead scope="col">
              <span className="sr-only">Costs more than it brings in</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {spend.workspaces.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5}>No AI spend or income this month.</TableCell>
            </TableRow>
          ) : null}
          {spend.workspaces.flatMap((w) => [
            <TableRow key={w.workspaceId} className="bg-muted/40">
              <TableHead scope="row" className="font-medium">
                <Link href={`/workspaces/${w.workspaceId}#ai`} className="underline underline-offset-4">
                  {w.workspaceName}
                </Link>
                {w.paused ? (
                  <Badge variant="warning" className="ml-2">
                    Paused
                  </Badge>
                ) : null}
              </TableHead>
              <TableCell className="text-right tabular-nums">{w.sites.reduce((sum, s) => sum + s.calls, 0)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatUsd(w.spentMicroUsd)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatPounds(w.incomePence)}</TableCell>
              <TableCell>{costsMoreThanItBrings(w) ? <Badge variant="destructive">Costs more than it brings in</Badge> : null}</TableCell>
            </TableRow>,
            ...w.sites.map((s) => (
              <TableRow key={`${w.workspaceId}-${s.siteId ?? "gone"}`}>
                <TableHead scope="row" className="pl-8 font-normal">
                  {s.siteName}
                </TableHead>
                <TableCell className="text-right tabular-nums">{s.calls}</TableCell>
                <TableCell className="text-right tabular-nums">{formatUsd(s.spentMicroUsd)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatPounds(s.incomePence)}</TableCell>
                <TableCell>{costsMoreThanItBrings(s) ? <Badge variant="warning">Costs more</Badge> : null}</TableCell>
              </TableRow>
            )),
          ])}
        </TableBody>
      </Table>
      <p className="mt-2 mb-8 max-w-3xl text-sm text-muted-foreground">
        Paid for AI: creator purchases and step packs paid that month (at list price), and each billed Pro Site&apos;s AI share (Pro&apos;s price over Plus&apos;s, for Sites on Pro now). Builds and packs given free bring in nothing.
        {spend.unpricedCalls > 0 ? ` ${spend.unpricedCalls} calls were to a model the price list doesn't know, so their cost isn't counted.` : ""}
      </p>

      <div className="grid max-w-3xl gap-6">
        <div id="budget" className="scroll-mt-20">
          <SectionCard title="Monthly budget">
            <form method="post" action="/ai-spend/budget" className="grid gap-4">
              <FormError message={query.field ? null : budgetError} />
              <Field
                id="budget"
                name="budget"
                label="Budget in US dollars"
                hint="Platform owners are emailed when a month's spend passes 80% and 100% of it. Nothing stops by itself. Leave it empty for no budget."
                inputMode="numeric"
                defaultValue={query.budget ?? (settings.budgetUsd ? String(settings.budgetUsd) : "")}
                className="w-40"
                error={query.field === "budget" ? budgetError : null}
              />
              <div>
                <Button type="submit">Save budget</Button>
              </div>
            </form>
          </SectionCard>
        </div>

        <div id="pause" className="scroll-mt-20">
          <SectionCard title={settings.pausedForAll ? "Paused for everyone" : "Pause for everyone"}>
            <form method="post" action="/ai-spend/pause" className="grid gap-4">
              <p className="text-sm text-muted-foreground">
                {settings.pausedForAll
                  ? "Nobody can start briefs, mixes or steps until it runs again."
                  : "Every Workspace's Designers see that it is paused and can't start briefs, mixes or steps. To pause one Workspace, use its page."}
              </p>
              <FormError message={query.field ? null : pauseError} />
              <input type="hidden" name="paused" value={settings.pausedForAll ? "no" : "yes"} />
              <TextAreaField id="pause-reason" name="reason" label="Reason" hint="Kept on the Platform log." maxLength={500} rows={2} required focusOnError error={query.field === "reason" ? pauseError : null} />
              <div>
                <Button type="submit" variant={settings.pausedForAll ? "default" : "destructive"}>
                  {settings.pausedForAll ? "Let it run again" : "Pause for everyone"}
                </Button>
              </div>
            </form>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
