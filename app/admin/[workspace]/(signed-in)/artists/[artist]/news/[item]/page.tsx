import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import { FIELD_GROUP } from "@/admin/components/field";
import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalNotice, itemNotice } from "@/admin/components/approval-controls";
import { ContentSaveBar } from "@/admin/components/content-save-bar";
import { SOCIAL_NOTICES, SocialPostFields } from "@/admin/components/social-post-fields";
import { socialPanelFor } from "@/social/posts";
import { socialRequestPanelFor } from "@/social/requests";
import { SOCIAL_SEND_AT_FIELD } from "@/admin/social-fields";
import { roleAllows } from "@/admin/permissions";
import { approvalOf } from "@/content/approvals";
import { FormChecks } from "@/admin/components/form-checks";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { MadeByAiBadge } from "@/admin/components/made-by-ai-badge";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { RICH_TEXT_HINT } from "@/components/rich-text-links";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { WhenInput } from "@/admin/components/when-input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import type { SettingsField } from "@/components/definition";
import type { RichTextBlock } from "@/components/rich-text";
import { textFromBlocks } from "@/components/rich-text-format";
import { formatSiteDateTime, siteDateTimeValue } from "@/content/dates";
import { editableNewsPost, newsArtist, newsNeedingAttention } from "@/content/news";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string; social?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit News post", await searchParams) };
}

/** The News post form, built from the same fields as Component settings, so it gets the same media picker and error handling. */
const POST_FIELDS: SettingsField[] = [
  { name: "title", label: "Title", kind: "text", check: "title", count: "title" },
  { name: "slug", label: "URL name", kind: "text", check: "slug", hint: "Lower-case letters, numbers and hyphens. Leave empty to make one from the title." },
  { name: "summary", label: "Summary", kind: "textarea", check: "summary", count: "summary", hint: "One or two sentences for lists and search results." },
  { name: "author", label: "Author", kind: "text", check: "optionalName", messages: { "name-too-long": "author-too-long" }, count: "name", hint: "Optional: who wrote it, such as Jane Doe. Sites can show it as By Jane Doe." },
  {
    name: "body",
    label: "Text",
    kind: "rich-text",
    hint: RICH_TEXT_HINT,
    warn: "long-body",
  },
  { name: "coverImage", label: "Cover image", kind: "media", accept: "image", hint: "Optional. Its alt text comes from the media library." },
  { name: "tags", label: "Tags", kind: "text", hint: "Optional, separated by commas, such as tour, new music. Lists can show only one tag." },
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

  return (
    <>
      <PageHeader title={draft.title} back={{ href: list, label: `${artist.name}: News` }}>
        <ContentStatusBadge status={post.status} />
        {post.madeByAi ? <MadeByAiBadge /> : null}
        {post.publishedAt ? (
          <span className="ml-2">
            {`${post.status === "scheduled" ? "Goes live" : "Dated"} ${formatSiteDateTime(post.publishedAt)} (UK time)`}
          </span>
        ) : null}
      </PageHeader>

      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />
      <NeedsAttentionNotice problems={attention} className="mb-6" />
      <FormChecks idPrefix="news" problems={problems}>
        <form method="post" action={`${base}/save`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields
            idPrefix="news"
            fields={POST_FIELDS}
            values={{
              title: draft.title,
              slug: draft.slug,
              summary: draft.summary,
              body: textFromBlocks(draft.body as RichTextBlock[]),
              coverImage: draft.coverImage ?? "",
              tags: draft.tags.join(", "),
              author: draft.author ?? "",
            }}
            problems={problems}
            media={media}
          />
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
          <ContentSaveBar base={base} access={artist.access} approval={approval} />
        </form>
      </FormChecks>

      <SectionCard title="More" className="mt-10 max-w-xl">
        <div className="flex flex-wrap gap-3">
          {post.hasDraft && post.publishedAt ? (
            <form method="post" action={`${base}/discard`}>
              <Button type="submit" variant="outline">
                Discard unpublished changes
              </Button>
            </form>
          ) : null}
          {post.publishedAt && socialPanel ? (
            <Button asChild variant="outline">
              <Link href={adminPath(slug, `/artists/${artist.id}/social/post?type=news&item=${post.id}`)}>Post again…</Link>
            </Button>
          ) : null}
          {post.publishedAt && canPublish ? (
            <form method="post" action={`${base}/unpublish`}>
              <Button type="submit" variant="outline">
                Unpublish
              </Button>
            </form>
          ) : null}
          {!post.publishedAt || canPublish ? (
            <Button asChild variant="destructive-outline">
              <Link href={`${base}/delete`}>Delete…</Link>
            </Button>
          ) : null}
        </div>
      </SectionCard>
    </>
  );
}
