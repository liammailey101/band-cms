import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireOwner } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { Button } from "@/admin/ui/button";
import { siteForPlan, whatStopsOnStandard } from "@/billing/plan";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; site: string }> };

export const metadata: Metadata = { title: "Move to Standard" };

/** Before a Site leaves Plus: what will stop, then confirm. Nothing is deleted (CONTEXT.md: Plan). Workspace owners only. */
export default async function MoveToStandardScreen({ params }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const { workspace } = await requireOwner(slug);
  const db = getDb();
  const site = await siteForPlan(db, workspace.id, siteId).catch((error) => {
    if (error instanceof WorkspaceError) notFound();
    throw error;
  });
  if (site.plan !== "plus") notFound();
  const stops = await whatStopsOnStandard(db, site.id);
  const billing = adminPath(slug, "/billing");

  return (
    <>
      <PageHeader title={`Move ${site.name} to Standard`}>{`${site.artistName}. Plus features stop on this Site; nothing is deleted, and they come back if you return to Plus.`}</PageHeader>
      <SectionCard title="What will stop">
        {stops.length === 0 ? (
          <p className="text-sm">This Site isn&apos;t using any Plus features at the moment, so nothing visitors see will change.</p>
        ) : (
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
        )}
        <div className="flex flex-wrap items-center gap-3">
          <form method="post" action={`${billing}/plan`}>
            <input type="hidden" name="site" value={site.id} />
            <input type="hidden" name="plan" value="standard" />
            <input type="hidden" name="confirm" value="1" />
            <Button type="submit">Move to Standard</Button>
          </form>
          <Button asChild variant="ghost">
            <Link href={`${billing}#sites`}>Keep Plus</Link>
          </Button>
        </div>
      </SectionCard>
    </>
  );
}
