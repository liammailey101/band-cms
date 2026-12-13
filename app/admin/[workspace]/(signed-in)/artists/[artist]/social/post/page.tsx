import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { firstNetworkId, SocialPostFields } from "@/admin/components/social-post-fields";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { SOCIAL_NETWORKS_FIELD, SOCIAL_SEND_AT_FIELD, TIKTOK_DISCLOSE_FIELD, TIKTOK_PRIVACY_FIELD } from "@/admin/social-fields";
import { Button } from "@/admin/ui/button";
import { CONTENT_TYPES } from "@/admin/content-types";
import { getDb } from "@/db/client";
import { isPostableType, postableItem } from "@/social/compose";
import { socialPanelFor } from "@/social/posts";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ type?: string; item?: string; error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Post to social media", await searchParams) };
}

const FAR_FUTURE = new Date("9999-12-31T00:00:00Z");

/**
 * Post again: send a published item to the Artist's Social accounts, now or
 * at a time to come, as often as Staff like (CONTEXT.md: Social post).
 */
export default async function PostAgainScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const type = query.type ?? "";
  if (!isPostableType(type)) notFound();
  const item = await postableItem(db, artistId, type, query.item ?? "", FAR_FUTURE);
  const panel = item ? await socialPanelFor(db, staff, artistId, type, item.id, { again: true }) : null;
  if (!item || !panel) notFound();
  const problems = problemsFromQuery(query).map((p) => (p.field === SOCIAL_NETWORKS_FIELD ? { ...p, id: firstNetworkId(panel, "post") } : p));
  const sendAtError = problems.find((p) => p.field === SOCIAL_SEND_AT_FIELD)?.message ?? null;
  const tiktokErrors = Object.fromEntries(problems.filter((p) => p.field === TIKTOK_PRIVACY_FIELD || p.field === TIKTOK_DISCLOSE_FIELD).map((p) => [p.field, p.message]));
  const itemPath = adminPath(slug, `/artists/${artistId}/${CONTENT_TYPES[type].section}/${item.id}`);

  return (
    <>
      <PageHeader title={`Post to social media: ${item.title}`} back={{ href: itemPath, label: item.title }}>
        Post this item again, now or later: as often as you like.
      </PageHeader>
      <FormChecks idPrefix="post" problems={problems}>
        <form method="post" action={adminPath(slug, `/artists/${artistId}/social/post/send?type=${type}&item=${item.id}`)} noValidate className="grid max-w-3xl gap-4">
          <SocialPostFields panel={panel} idPrefix="post" intro="Posted when you press Post, or at the time you give." sendAtError={sendAtError} tiktokErrors={tiktokErrors} />
          <Button type="submit" className="justify-self-start">
            Post
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
