import type { Metadata } from "next";
import Link from "next/link";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { ReleaseFormFields } from "@/admin/components/release-form-fields";
import { SectionCard } from "@/admin/components/section-card";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { formatSiteDay } from "@/content/dates";
import { RELEASE_TYPE_LABELS } from "@/content/release-names";
import { editableRelease, releasesArtist } from "@/content/releases";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string; published?: string; unpublished?: string; discarded?: string }>;
};

export const metadata: Metadata = { title: "Edit Release" };

const NOTICES = {
  saved: "Draft saved. Visitors see it only after you publish.",
  published: "Published.",
  unpublished: "Unpublished. It is no longer on any Site; it is kept as a Draft.",
  discarded: "Unpublished changes discarded.",
} as const;

/** Edit and publish one Release. Editors of the Artist and owners only. */
export default async function ReleaseScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: releaseId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await releasesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const release = await editableRelease(db, staff, artist.id, releaseId).catch(notFoundOnRefusal);
  const media = await mediaPickerOptions(db, staff, slug, artist.id, release.draft.artwork ? [release.draft.artwork] : []);
  const list = adminPath(slug, `/artists/${artist.id}/releases`);
  const base = `${list}/${release.id}`;
  const error = workspaceErrorMessage(query.error);
  const notice = (Object.keys(NOTICES) as (keyof typeof NOTICES)[]).find((key) => query[key]);
  const published = release.status !== "draft";

  return (
    <>
      <PageHeader title={release.draft.title} back={{ href: list, label: `${artist.name}: Releases` }}>
        <span className="mr-2">{`${RELEASE_TYPE_LABELS[release.draft.type]}, ${formatSiteDay(release.draft.releaseDate)}`}</span>
        <ContentStatusBadge status={release.status} />
      </PageHeader>
      {notice ? <Notice className="mb-6">{NOTICES[notice]}</Notice> : null}
      <FormError message={error} className="mb-6" />

      <form method="post" action={`${base}/save`} className="grid max-w-3xl gap-6">
        <ReleaseFormFields draft={release.draft} invalid={error && query.field ? { field: query.field, message: error } : null} media={media} />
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
          {release.hasDraft && published ? (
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
