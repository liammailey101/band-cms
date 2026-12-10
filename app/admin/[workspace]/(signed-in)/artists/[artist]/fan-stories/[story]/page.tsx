import type { Metadata } from "next";
import Link from "next/link";
import { FAN_STORY_STATUS } from "@/admin/components/fan-story-status";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { formatSiteDateTime, formatSiteDay } from "@/content/dates";
import { getDb } from "@/db/client";
import { fanStoryForStaff } from "@/fans/fan-stories";

type Props = {
  params: Promise<{ workspace: string; artist: string; story: string }>;
  searchParams: Promise<{ error?: string; approved?: string; declined?: string }>;
};

export const metadata: Metadata = { title: "Fan story" };

/** One Fan story, with its photos, to approve, decline (or take down) or delete. */
export default async function FanStoryScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, story: storyId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const story = await fanStoryForStaff(getDb(), staff, artistId, storyId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${story.artistId}/fan-stories`);
  const base = `${list}/${story.id}`;
  const status = FAN_STORY_STATUS[story.status];

  return (
    <>
      <PageHeader title={story.title} back={{ href: list, label: "Fan stories" }}>
        From {story.authorName}
        {story.siteName ? `, sent on ${story.siteName}` : ""} {formatSiteDateTime(story.createdAt)} (UK time).
      </PageHeader>
      {query.approved ? <Notice className="mb-6">Approved. It shows on every Site with the Fan stories Component.</Notice> : null}
      {query.declined ? <Notice className="mb-6">Declined. It doesn&apos;t show on any Site.</Notice> : null}
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      <p className="mb-4">
        <Badge variant={status.badge}>{status.label}</Badge>
      </p>
      {story.gig ? <p className="mb-4 text-sm">About the gig at {story.gig.name}, {formatSiteDay(story.gig.date)}.</p> : null}
      <div className="mb-6 grid max-w-prose gap-3 whitespace-pre-line">{story.body}</div>
      {story.photos.length > 0 ? (
        <ul className="mb-6 grid max-w-3xl grid-cols-2 gap-4" aria-label="Photos">
          {story.photos.map((photo) => (
            <li key={photo.id} className="grid gap-2">
              <img
                src={`${base}/photos/${photo.id}/w${photo.variants.find((w) => w >= 640) ?? photo.variants[photo.variants.length - 1]}.webp`}
                width={photo.width}
                height={photo.height}
                alt={photo.altText}
                className="h-auto w-full rounded-md border"
              />
              {/* Shown so Staff can check the description; screen readers already hear it as the alt text. */}
              <p className="text-sm text-muted-foreground" aria-hidden="true">
                Description: {photo.altText}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {story.status !== "approved" ? (
          <form method="post" action={`${base}/approve`}>
            <Button type="submit">Approve</Button>
          </form>
        ) : null}
        {story.status !== "declined" ? (
          <form method="post" action={`${base}/decline`}>
            <Button type="submit" variant="outline">
              {story.status === "approved" ? "Take down" : "Decline"}
            </Button>
          </form>
        ) : null}
        <Button asChild variant="destructive-outline">
          <Link href={`${base}/delete`}>Delete…</Link>
        </Button>
      </div>
    </>
  );
}
