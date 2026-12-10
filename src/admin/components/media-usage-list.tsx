import Link from "next/link";
import { adminPath } from "@/admin/request-context";

import { CONTENT_TYPES } from "@/admin/content-types";
import type { ContentUsage } from "@/media/media";

function usagePath(item: ContentUsage) {
  if (item.type === "profile") return "profile";
  if (item.type === "lineup-member") return `lineup/${item.id}`;
  return `${CONTENT_TYPES[item.type].section}/${item.id}`;
}

function usageName(item: ContentUsage) {
  if (item.type === "profile") return "Artist profile";
  if (item.type === "lineup-member") return `Line-up member: ${item.title}`;
  return `${CONTENT_TYPES[item.type].item}: ${item.title}`;
}

type Usage = { pageId: string; title: string; path: string; siteName: string };

/** The Pages and Content items (News posts, Releases, galleries) that use a media item, each linked to where it is edited. */
export function MediaUsageList({
  slug,
  artistId,
  usage,
  content = [],
  lead,
}: {
  slug: string;
  artistId: string;
  usage: Usage[];
  content?: ContentUsage[];
  lead: string;
}) {
  if (usage.length === 0 && content.length === 0) return <p className="text-sm text-muted-foreground">Nothing uses it.</p>;
  return (
    <>
      <p className="text-sm">{lead}</p>
      <ul className="list-disc pl-5 text-sm">
        {usage.map((page) => (
          <li key={page.pageId}>
            <Link href={adminPath(slug, `/pages/${page.pageId}`)} className="inline-block py-1 underline underline-offset-4">
              {`${page.siteName}: ${page.title} (${page.path})`}
            </Link>
          </li>
        ))}
        {content.map((item) => (
          <li key={`${item.type}:${item.id}`}>
            <Link href={adminPath(slug, `/artists/${artistId}/${usagePath(item)}`)} className="inline-block py-1 underline underline-offset-4">
              {usageName(item)}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
