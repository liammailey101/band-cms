import Link from "next/link";
import { adminPath } from "@/admin/request-context";

import type { ContentUsage } from "@/media/media";

type Usage = { pageId: string; title: string; path: string; siteName: string };

const SECTION_NAMES: Record<ContentUsage["section"], string> = { news: "News post", releases: "Release", "photo-galleries": "Photo gallery" };

/** The Pages and Content items (News posts, Releases) that use a media item, each linked to where it is edited. */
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
            <Link href={adminPath(slug, `/pages/${page.pageId}`)} className="underline underline-offset-4">
              {`${page.siteName}: ${page.title} (${page.path})`}
            </Link>
          </li>
        ))}
        {content.map((item) => (
          <li key={item.id}>
            <Link href={adminPath(slug, `/artists/${artistId}/${item.section}/${item.id}`)} className="underline underline-offset-4">
              {`${SECTION_NAMES[item.section]}: ${item.title}`}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
