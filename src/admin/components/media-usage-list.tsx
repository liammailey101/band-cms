import Link from "next/link";
import { adminPath } from "@/admin/request-context";

type Usage = { pageId: string; title: string; path: string; siteName: string };

/** The Pages that use a media item, each linked to its builder. */
export function MediaUsageList({ slug, usage, lead }: { slug: string; usage: Usage[]; lead: string }) {
  if (usage.length === 0) return <p className="text-sm text-muted-foreground">No Page uses it.</p>;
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
      </ul>
    </>
  );
}
