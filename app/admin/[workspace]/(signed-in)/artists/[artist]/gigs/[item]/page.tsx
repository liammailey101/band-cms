import type { Metadata } from "next";
import Link from "next/link";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { GIG_FIELDS, gigFormValues } from "@/admin/gig-form";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { formatSiteDay } from "@/content/dates";
import { editableGig, gigName, gigsArtist } from "@/content/gigs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string; published?: string; unpublished?: string; discarded?: string }>;
};

export const metadata: Metadata = { title: "Edit Gig" };

const NOTICES = {
  saved: "Draft saved. Visitors see it only after you publish.",
  published: "Published.",
  unpublished: "Unpublished. It is no longer on any Site; it is kept as a Draft.",
  discarded: "Unpublished changes discarded.",
} as const;

/** Edit and publish one Gig. Editors of the Artist and owners only. */
export default async function GigScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: gigId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await gigsArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const gig = await editableGig(db, staff, artist.id, gigId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/gigs`);
  const base = `${list}/${gig.id}`;
  const error = workspaceErrorMessage(query.error);
  const notice = (Object.keys(NOTICES) as (keyof typeof NOTICES)[]).find((key) => query[key]);
  const published = gig.status !== "draft";

  return (
    <>
      <PageHeader title={gigName(gig.draft)} back={{ href: list, label: `${artist.name}: Gigs` }}>
        <span className="mr-2">{formatSiteDay(gig.draft.date)}</span>
        <ContentStatusBadge status={gig.status} />
      </PageHeader>
      {notice ? <Notice className="mb-6">{NOTICES[notice]}</Notice> : null}
      <FormError message={error} className="mb-6" />

      <form method="post" action={`${base}/save`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="gig" fields={GIG_FIELDS} values={gigFormValues(gig.draft)} invalid={error && query.field ? { field: query.field, message: error } : null} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="secondary">
            Save draft
          </Button>
          <Button type="submit" formAction={`${base}/publish`}>
            Save and publish
          </Button>
        </div>
      </form>

      <SectionCard title="More" className="mt-10 max-w-xl">
        <div className="flex flex-wrap gap-3">
          {gig.hasDraft && published ? (
            <form method="post" action={`${base}/discard`}>
              <Button type="submit" variant="outline">
                Discard unpublished changes
              </Button>
            </form>
          ) : null}
          {published ? (
            <form method="post" action={`${base}/unpublish`}>
              <Button type="submit" variant="outline">
                Unpublish
              </Button>
            </form>
          ) : null}
          <Button asChild variant="destructive">
            <Link href={`${base}/delete`}>Delete…</Link>
          </Button>
        </div>
      </SectionCard>
    </>
  );
}
