import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { Notice } from "@/admin/components/notice";
import { problemsFromQuery } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { mayStartWizard, wizardsFor } from "@/wizard/site-wizards";
import { notFound } from "next/navigation";

type Props = { params: Promise<{ workspace: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "New Site" };

/** New Site (CONTEXT.md: New Site wizard): start one, or carry on with one left part-way. */
export default async function NewSitePage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  if (!(await mayStartWizard(db, staff))) notFound();
  const wizards = await wizardsFor(db, staff);
  const [problem] = problemsFromQuery(query);
  return (
    <>
      <PageHeader title="New Site">
        A few questions about the band and the Site, then the AI site creator offers three designs to choose from. Nothing is made until {staff.isOwner ? "you build" : "an owner builds"} one.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6 max-w-2xl">Deleted.</Notice> : null}
      {problem ? (
        <p role="alert" className="mb-6 font-medium text-destructive">
          {problem.message}
        </p>
      ) : null}
      <Button asChild className="mb-8">
        <Link href={adminPath(slug, "/new-site/artist")}>Start a new Site</Link>
      </Button>
      {wizards.length ? (
        <SectionCard title="Carry on where you left off" className="max-w-2xl">
          <ul className="grid gap-3">
            {wizards.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Link href={adminPath(slug, `/new-site/${w.id}/${w.resumeStep}`)} className="font-medium underline-offset-4 hover:underline">
                    {`New Site for ${w.artistName}`}
                  </Link>
                  {w.waiting ? (
                    <Badge variant="warning" className="ml-2">
                      Waiting on you
                    </Badge>
                  ) : null}
                  <p className="text-sm text-muted-foreground">{`Last changed ${formatSiteDateTime(w.updatedAt)}${w.startedBy && staff.isOwner ? ` · started by ${w.startedBy}` : ""}`}</p>
                </div>
                <Button asChild variant="destructive-outline" size="sm">
                  <Link href={adminPath(slug, `/new-site/${w.id}/delete`)}>
                    Delete<span className="sr-only">{` the New Site for ${w.artistName}`}</span>
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
    </>
  );
}
