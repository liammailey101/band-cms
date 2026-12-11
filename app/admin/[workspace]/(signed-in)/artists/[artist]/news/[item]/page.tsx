import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalNotice, itemNotice, PublishButton } from "@/admin/components/approval-controls";
import { roleAllows } from "@/admin/permissions";
import { approvalOf } from "@/content/approvals";
import { FormError } from "@/admin/components/form-error";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { RICH_TEXT_HINT } from "@/components/rich-text-links";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import type { SettingsField } from "@/components/definition";
import type { RichTextBlock } from "@/components/rich-text";
import { textFromBlocks } from "@/components/rich-text-format";
import { formatSiteDateTime, siteDateTimeValue } from "@/content/dates";
import { editableNewsPost, newsArtist } from "@/content/news";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string }>;
};

export const metadata: Metadata = { title: "Edit News post" };

/** The News post form, built from the same fields as Component settings, so it gets the same media picker and error handling. */
const POST_FIELDS: SettingsField[] = [
  { name: "title", label: "Title", kind: "text" },
  { name: "slug", label: "URL name", kind: "text", hint: "Lower-case letters, numbers and hyphens. Leave empty to make one from the title." },
  { name: "summary", label: "Summary", kind: "textarea", hint: "One or two sentences for lists and search results. Up to 300 characters." },
  { name: "author", label: "Author", kind: "text", hint: "Optional: who wrote it, such as Jane Doe. Sites can show it as By Jane Doe." },
  {
    name: "body",
    label: "Text",
    kind: "rich-text",
    hint: RICH_TEXT_HINT,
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
  const approval = await approvalOf(db, "news", post.id);
  const { draft } = post;
  const media = await mediaPickerOptions(db, staff, slug, artist.id, draft.coverImage ? [draft.coverImage] : []);
  const list = adminPath(slug, `/artists/${artist.id}/news`);
  const base = `${list}/${post.id}`;
  const error = workspaceErrorMessage(query.error);
  const invalid = error && query.field ? { field: query.field, message: error } : null;
  const goLiveError = invalid?.field === "goLiveAt" ? invalid.message : null;
  const notice = itemNotice(query);
  const canPublish = roleAllows(artist.access, "publish-content");

  return (
    <>
      <PageHeader title={draft.title} back={{ href: list, label: `${artist.name}: News` }}>
        <ContentStatusBadge status={post.status} />
        {post.publishedAt ? (
          <span className="ml-2">
            {`${post.status === "scheduled" ? "Goes live" : "Dated"} ${formatSiteDateTime(post.publishedAt)} (UK time)`}
          </span>
        ) : null}
      </PageHeader>

      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />
      <FormError message={error} className="mb-6" />

      <form method="post" action={`${base}/save`} className="grid max-w-3xl gap-4">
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
          invalid={invalid?.field === "goLiveAt" ? null : invalid}
          media={media}
        />
        {canPublish ? (
          <div className="grid gap-2">
            <Label htmlFor="news-goLiveAt">Date and time it goes live (UK time)</Label>
            <Input
              id="news-goLiveAt"
              name="goLiveAt"
              type="datetime-local"
              className="max-w-xs"
              defaultValue={post.publishedAt ? siteDateTimeValue(post.publishedAt) : ""}
              aria-describedby={goLiveError ? "news-goLiveAt-hint news-goLiveAt-error" : "news-goLiveAt-hint"}
              aria-invalid={goLiveError ? true : undefined}
              autoFocus={!!goLiveError}
            />
            <p id="news-goLiveAt-hint" className="text-sm text-muted-foreground">
              Used by Save and publish only. Leave empty to publish now. A time to come schedules the post; a past one back-dates it.
            </p>
            {goLiveError ? (
              <p id="news-goLiveAt-error" className="text-sm font-medium text-destructive">
                {goLiveError}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="secondary">
            Save draft
          </Button>
          <PublishButton base={base} access={artist.access} />
        </div>
      </form>

      <SectionCard title="More" className="mt-10 max-w-xl">
        <div className="flex flex-wrap gap-3">
          {post.hasDraft && post.publishedAt ? (
            <form method="post" action={`${base}/discard`}>
              <Button type="submit" variant="outline">
                Discard unpublished changes
              </Button>
            </form>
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
