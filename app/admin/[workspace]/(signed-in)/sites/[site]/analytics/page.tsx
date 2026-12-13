import type { Metadata } from "next";
import { ACTION_LABELS, ANALYTICS_ACTIONS } from "@/analytics/actions";
import { NETWORK_NAMES } from "@/social/posts";
import { readDayRange, siteAnalytics } from "@/analytics/reports";
import { AnalyticsRangeForm } from "@/admin/components/analytics-range";
import { DailyBarChart } from "@/admin/components/daily-bar-chart";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDate } from "@/content/dates";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<{ from?: string; to?: string; days?: string }>;
};

export const metadata: Metadata = { title: "Analytics" };

const formatCount = (value: number) => value.toLocaleString("en-GB");
const dayLabel = (day: string, style: "short" | "long" = "short") => formatSiteDate(new Date(`${day}T12:00:00Z`), style);

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="grid gap-1 rounded-lg border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-3xl font-semibold tabular-nums">{formatCount(value)}</dd>
    </div>
  );
}

function CountTable({ caption, head, valueHead = "Page views", rows, empty }: { caption: string; head: string; valueHead?: string; rows: { name: string; views: number }[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <Table>
      <caption className="sr-only">{caption}</caption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{head}</TableHead>
          <TableHead scope="col" className="text-right">
            {valueHead}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.name}>
            <TableCell className="break-all">{row.name}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(row.views)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * A Site's analytics (#189): visitors and page views per day over a range, its most viewed addresses
 * and the websites visitors came from, counted without cookies while the Site has Plus. Owners, and
 * the Editors and Designers of its Artist.
 */
export default async function SiteAnalyticsScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const now = new Date();
  const query = await searchParams;
  const range = readDayRange(query, now);
  const { staff } = await requireStaff(slug);
  const report = await siteAnalytics(getDb(), staff, siteId, range).catch(notFoundOnRefusal);
  const { site, totals, days } = report;
  const path = adminPath(slug, `/sites/${site.id}/analytics`);
  const busiest = days.reduce((best, day) => (day.visitors > best.visitors ? day : best), days[0]);
  const between = `${dayLabel(range.from, "long")} to ${dayLabel(range.to, "long")}`;
  const summary =
    totals.visitors === 0
      ? `Bar chart of visitors per day, ${between}: no visitors.`
      : `Bar chart of visitors per day, ${between}: ${formatCount(totals.visitors)} in all, most on ${dayLabel(busiest.day, "long")} (${formatCount(busiest.visitors)}). The table "Each day" below gives every day's numbers.`;

  return (
    <>
      <PageHeader title={`${site.name}: Analytics`} back={{ href: adminPath(slug, `/sites/${site.id}`), label: "Pages" }}>
        {`${site.artistName} · ${between}`}
      </PageHeader>
      <div className="grid gap-6">
        {report.counting ? null : (
          <Notice>
            Visits to this Site are not being counted: analytics come with the Plus Plan. Counts from when it had Plus are kept and shown here.
          </Notice>
        )}

        <AnalyticsRangeForm path={path} range={range} query={query} />

        <dl className="grid gap-4 sm:grid-cols-2">
          <Total label="Visitors" value={totals.visitors} />
          <Total label="Page views" value={totals.pageViews} />
        </dl>
        <p className="max-w-prose text-sm text-muted-foreground">
          Counted without cookies. A visitor is counted once a day: someone who comes back on another day is counted again, so Visitors adds up
          each day&apos;s visitors. Bots and Staff previews are left out.
        </p>

        <SectionCard title="Visitors per day">
          <DailyBarChart summary={summary} label="visitors" days={days.map((day) => ({ day: day.day, value: day.visitors, dayLabel: dayLabel(day.day) }))} />
          <details>
            <summary className="cursor-pointer text-sm font-medium underline underline-offset-4">Each day</summary>
            <Table>
              <caption className="sr-only">Visitors and page views each day</caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Day</TableHead>
                  <TableHead scope="col" className="text-right">
                    Visitors
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Page views
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...days].reverse().map((day) => (
                  <TableRow key={day.day}>
                    <TableHead scope="row" className="font-normal">
                      <time dateTime={day.day}>{dayLabel(day.day, "long")}</time>
                    </TableHead>
                    <TableCell className="text-right tabular-nums">{formatCount(day.visitors)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(day.pageViews)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </details>
        </SectionCard>

        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="What visitors did">
            <Table>
              <caption className="sr-only">What visitors did</caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Action</TableHead>
                  <TableHead scope="col" className="text-right">
                    Times
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ANALYTICS_ACTIONS.map((action) => (
                  <TableRow key={action}>
                    <TableHead scope="row" className="font-normal">
                      {ACTION_LABELS[action]}
                    </TableHead>
                    <TableCell className="text-right tabular-nums">{formatCount(report.actions[action])}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-sm text-muted-foreground">
              Ticket and Listen clicks are counted when the visitor&apos;s browser reports them, which most do; Firefox doesn&apos;t, so they count a
              little low.
            </p>
          </SectionCard>
          <SectionCard title="Visits from Social posts">
            <CountTable
              caption="Visits from Social posts, by network"
              head="Network"
              valueHead="Visits"
              rows={report.socialVisits.map((v) => ({ name: NETWORK_NAMES[v.network], views: v.visits }))}
              empty="No visits from Social post links in these days. Only Facebook posts carry a link: Instagram and TikTok visits show under Where visitors came from."
            />
          </SectionCard>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="Most viewed pages">
            <CountTable caption="Most viewed pages" head="Address" rows={report.pages.map((p) => ({ name: p.path, views: p.views }))} empty="No page views in these days." />
          </SectionCard>
          <SectionCard title="Where visitors came from">
            <CountTable
              caption="Websites visitors came from"
              head="Website"
              rows={report.referrers.map((r) => ({ name: r.source, views: r.views }))}
              empty="No visits from other websites in these days. Visits from typed addresses, bookmarks and most apps don't say where they came from."
            />
          </SectionCard>
        </div>
      </div>
    </>
  );
}
