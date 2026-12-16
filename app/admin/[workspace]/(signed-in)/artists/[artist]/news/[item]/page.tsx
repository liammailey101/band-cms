import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import { FIELD_GROUP } from "@/admin/components/field";
import type { Metadata } from "next";
import { ApprovalNotice, itemNotice } from "@/admin/components/approval-controls";
import { SOCIAL_NOTICES, SocialPostFields } from "@/admin/components/social-post-fields";
import { socialPanelFor } from "@/social/posts";
import { socialRequestPanelFor } from "@/social/requests";
import { SOCIAL_SEND_AT_FIELD } from "@/admin/social-fields";
import { roleAllows } from "@/admin/permissions";
import { approvalOf } from "@/content/approvals";
import { FormChecks } from "@/admin/components/form-checks";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { MadeByAiBadge } from "@/admin/components/made-by-ai-badge";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { RICH_TEXT_HINT } from "@/components/rich-text-links";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { WhenInput } from "@/admin/components/when-input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import type { SettingsField } from "@/components/definition";
import type { RichTextBlock } from "@/components/rich-text";
import { textFromBlocks } from "@/components/rich-text-format";
import { formatSiteDateTime, siteDateTimeValue } from "@/content/dates";
import { editableNewsPost, MAX_NEWS_TAG, newsArtist, newsNeedingAttention, newsTagCounts } from "@/content/news";
import { liveItemAddress } from "@/content/item-preview";
import { headers } from "next/headers";
import { ContentEditor } from "@/admin/components/content-editor";
import { TagField } from "@/admin/components/tag-field";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string; social?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit News post", await searchParams) };
}

/** The News post's writing fields, built from the same fields as Component settings, so they get the same media picker and error handling. */
const WRITING_FIELDS: SettingsField[] = [
  { name: "title", label: "Title", kind: "text", check: "title", count: "title" },
  { name: "summary", label: "Summary", kind: "textarea", check: "summary", count: "summary", hint: "One or two sentences for lists and search results." },
  { name: "author", label: "Author", kind: "text", check: "optionalName", messages: { "name-too-long": "author-too-long" }, count: "name", hint: "Optional: who wrote it, such as Jane Doe. Sites can show it as By Jane Doe." },
  {
    name: "body",
    label: "Text",
    kind: "rich-text",
    hint: RICH_TEXT_HINT,
    warn: "long-body",
  },
];

/** The fields in the Publishing panel, beside the writing. */
const PANEL_FIELDS: SettingsField[] = [
  { name: "coverImage", label: "Cover image", kind: "media", accept: "image", hint: "Optional. Its alt text comes from the media library." },
  { name: "slug", label: "URL name", kind: "text", check: "slug", hint: "Lower-case letters, numbers and hyphens. Leave empty to make one from the title." },
];

/** Write and publish one News post. Editors of the Artist and owners only. */
export default async function NewsPostScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: postId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await newsArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const post = await editableNewsPost(db, staff, artist.id, postId).catch(notFoundOnRefusal);
  const attention = (await newsNeedingAttention.among(db, artist.id, [post.id])).get(post.id);
  const approval = await approvalOf(db, "news", post.id);
  const { draft } = post;
  const media = await mediaPickerOptions(db, staff, slug, artist.id, draft.coverImage ? [draft.coverImage] : []);
  const list = adminPath(slug, `/artists/${artist.id}/news`);
  const base = `${list}/${post.id}`;
  const problems = problemsFromQuery(query);
  const goLiveError = problems.find((p) => p.field === "goLiveAt")?.message ?? null;
  const notice = (query.social && SOCIAL_NOTICES[query.social]) || itemNotice(query);
  const canPublish = roleAllows(artist.access, "publish-content");
  const socialPanel = canPublish ? await socialPanelFor(db, staff, artist.id, "news", post.id, { hasImage: Boolean(draft.coverImage) }) : null;
  const socialRequest = canPublish ? null : await socialRequestPanelFor(db, staff, artist.id, "news", post.id, { hasImage: Boolean(draft.coverImage) });
  const knownTags = await newsTagCounts(db, staff, artist.id);
  const viewOnSite = await liveItemAddress(db, artist.id, "news", post.id, adminOrigin(await headers()));

  return (
    <>
      <PageHeader title={draft.title} back={{ href: list, label: `${artist.name}: News` }}>
        {post.madeByAi ? <MadeByAiBadge /> : null}
      </PageHeader>

      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />
      <NeedsAttentionNotice problems={attention} className="mb-6" />
      <FormChecks idPrefix="news" problems={problems}>
        <ContentEditor
          idPrefix="news"
          base={base}
          status={post.status}
          published={Boolean(post.publishedAt)}
          hasDraft={post.hasDraft}
          access={artist.access}
          approval={approval}
          viewOnSite={viewOnSite}
          postAgainHref={post.publishedAt && socialPanel ? adminPath(slug, `/artists/${artist.id}/social/post?type=news&item=${post.id}`) : null}
          facts={post.publishedAt ? `${post.status === "scheduled" ? "Goes live" : "Dated"} ${formatSiteDateTime(post.publishedAt)} (UK time)` : null}
          side={
            <>
              {canPublish ? (
                <div data-invalid={goLiveError ? "" : undefined} className={FIELD_GROUP}>
                  <Label htmlFor="news-goLiveAt">Date and time it goes live (UK time)</Label>
                  <p id="news-goLiveAt-hint" className="text-sm text-muted-foreground">
                    Used by Save and publish only. Leave empty to publish now. A time to come schedules the post; a past one back-dates it.
                  </p>
                  {goLiveError ? (
                    <p id="news-goLiveAt-error" className="text-sm font-medium text-destructive">
                      {goLiveError}
                    </p>
                  ) : null}
                  <WhenInput
                    id="news-goLiveAt"
                    name="goLiveAt"
                    type="datetime-local"
                    defaultValue={post.publishedAt ? siteDateTimeValue(post.publishedAt) : ""}
                    aria-describedby={goLiveError ? "news-goLiveAt-error news-goLiveAt-hint" : "news-goLiveAt-hint"}
                    aria-invalid={goLiveError ? true : undefined}
                  />
                </div>
              ) : null}
              <SettingsFields idPrefix="news" fields={PANEL_FIELDS} values={{ coverImage: draft.coverImage ?? "", slug: draft.slug }} problems={problems} media={media} />
              <TagField
                id="news-tags"
                label="Tags"
                hint="Optional, such as tour or new music. Lists can show only one tag."
                initial={draft.tags}
                known={knownTags}
                maxLength={MAX_NEWS_TAG}
                similarBox={false}
                error={problems.find((p) => p.field === "tags")?.message ?? null}
              />
            </>
          }
        >
          <SettingsFields
            idPrefix="news"
            fields={WRITING_FIELDS}
            values={{
              title: draft.title,
              summary: draft.summary,
              body: textFromBlocks(draft.body as RichTextBlock[]),
              author: draft.author ?? "",
            }}
            problems={problems}
            media={media}
          />
          {socialPanel ? <SocialPostFields panel={socialPanel} idPrefix="news" /> : null}
          {socialRequest ? (
            <SocialPostFields
              panel={socialRequest.panel}
              idPrefix="news"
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
