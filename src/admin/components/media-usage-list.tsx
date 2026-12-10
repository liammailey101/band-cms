import Link from "next/link";
import { adminPath } from "@/admin/request-context";

type Usage = { pageId: string; title: string; path: string; siteName: string };
type NewsUsage = { postId: string; title: string };

/** The Pages and News posts that use a media item, each linked to where it is edited. */
export function MediaUsageList({
  slug,
  artistId,
  usage,
  news = [],
  lead,
}: {
  slug: string;
  artistId: string;
  usage: Usage[];
  news?: NewsUsage[];
  lead: string;
}) {
  if (usage.length === 0 && news.length === 0) return <p className="text-sm text-muted-foreground">Nothing uses it.</p>;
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
        {news.map((post) => (
          <li key={post.postId}>
            <Link href={adminPath(slug, `/artists/${artistId}/news/${post.postId}`)} className="underline underline-offset-4">
              {`News post: ${post.title}`}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
