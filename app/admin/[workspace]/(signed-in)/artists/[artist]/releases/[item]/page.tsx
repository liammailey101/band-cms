import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import type { Metadata } from "next";
import { ApprovalNotice, itemNotice } from "@/admin/components/approval-controls";
import { SOCIAL_NOTICES, SocialPostFields } from "@/admin/components/social-post-fields";
import { socialPanelFor } from "@/social/posts";
import { socialRequestPanelFor } from "@/social/requests";
import { SOCIAL_SEND_AT_FIELD } from "@/admin/social-fields";
import { roleAllows } from "@/admin/permissions";
import { approvalOf } from "@/content/approvals";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { ReleaseFormFields, ReleasePanelFields } from "@/admin/components/release-form-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { formatSiteDay } from "@/content/dates";
import { RELEASE_TYPE_LABELS } from "@/content/release-names";
import { editableRelease, releaseMediaIds, releasesArtist, releasesNeedingAttention } from "@/content/releases";
import { getDb } from "@/db/client";
import { liveItemAddress } from "@/content/item-preview";
import { headers } from "next/headers";
import { ContentEditor } from "@/admin/components/content-editor";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string; social?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit Release", await searchParams) };
}

/** Edit and publish one Release. Editors of the Artist and owners only. */
export default async function ReleaseScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: releaseId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await releasesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const release = await editableRelease(db, staff, artist.id, releaseId).catch(notFoundOnRefusal);
  const attention = (await releasesNeedingAttention.among(db, artist.id, [release.id])).get(release.id);
  const approval = await approvalOf(db, "release", release.id);
  const media = await mediaPickerOptions(db, staff, slug, artist.id, releaseMediaIds(release.draft));
  const list = adminPath(slug, `/artists/${artist.id}/releases`);
  const base = `${list}/${release.id}`;
  const problems = problemsFromQuery(query);
  const notice = (query.social && SOCIAL_NOTICES[query.social]) || itemNotice(query);
  const canPublish = roleAllows(artist.access, "publish-content");
  const socialPanel = canPublish ? await socialPanelFor(db, staff, artist.id, "release", release.id, { hasImage: Boolean(release.draft.artwork) }) : null;
  const socialRequest = canPublish ? null : await socialRequestPanelFor(db, staff, artist.id, "release", release.id, { hasImage: Boolean(release.draft.artwork) });
  const published = release.status !== "draft";
  const viewOnSite = await liveItemAddress(db, artist.id, "release", release.id, adminOrigin(await headers()));

  return (
    <>
      <PageHeader title={release.draft.title} back={{ href: list, label: `${artist.name}: Releases` }}>
        <span className="mr-2">{`${RELEASE_TYPE_LABELS[release.draft.type]}, ${formatSiteDay(release.draft.releaseDate)}`}</span>
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />
      <NeedsAttentionNotice problems={attention} className="mb-6" />

      <FormChecks idPrefix="release" problems={problems}>
        <ContentEditor
          idPrefix="release"
          base={base}
          status={release.status}
          published={published}
          hasDraft={release.hasDraft}
          access={artist.access}
          approval={approval}
          viewOnSite={viewOnSite}
          postAgainHref={published && socialPanel ? adminPath(slug, `/artists/${artist.id}/social/post?type=release&item=${release.id}`) : null}
          side={<ReleasePanelFields draft={release.draft} problems={problems} media={media} />}
        >
          <ReleaseFormFields draft={release.draft} problems={problems} media={media} panelApart />
          {socialPanel ? <SocialPostFields panel={socialPanel} idPrefix="release" /> : null}
          {socialRequest ? (
            <SocialPostFields
              panel={socialRequest.panel}
              idPrefix="release"
              intro="Sent when Staff approve this, or at the time you give if that is later."
              values={socialRequest.request ?? undefined}
              sendAtError={problems.find((p) => p.field === SOCIAL_SEND_AT_FIELD)?.message ?? null}
            />
          ) : null}
        </ContentEditor>
      </FormChecks>
    </>
  );
}
