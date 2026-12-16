import Link from "next/link";
import type { ReactNode } from "react";
import { adminPath } from "../paths";
import { PageHeader } from "./page-header";

/** The tabs of a Site's Pages screen, each its own address. */
export type SitePagesTab = "pages" | "layouts" | "settings";

const TABS: { tab: SitePagesTab; label: string; path: string }[] = [
  { tab: "pages", label: "Pages", path: "" },
  { tab: "layouts", label: "Frame and layouts", path: "/layouts" },
  { tab: "settings", label: "Settings", path: "/settings" },
];

const TAB_LINK =
  "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground aria-[current]:bg-card aria-[current]:text-foreground aria-[current]:shadow-sm aria-[current]:ring-1 aria-[current]:ring-border";

/**
 * The top of each tab of a Site's Pages screen: its title, the Site's Artist and address, the tabs as
 * links (Pages, Frame and layouts, Settings) and the tab's actions, such as New Page.
 */
export function SitePagesHeader({
  slug,
  site,
  address,
  tab,
  actions,
}: {
  slug: string;
  site: { id: string; name: string; artistName: string };
  /** The Site's own address, to visit it. */
  address: string;
  tab: SitePagesTab;
  actions?: ReactNode;
}) {
  return (
    <>
      <PageHeader title={`${site.name}: Pages`} actions={actions}>
        {`${site.artistName} · `}
        <a href={address} className="underline underline-offset-4">
          {address}
        </a>
      </PageHeader>
      <nav aria-label="Pages screen" className="mb-6 flex flex-wrap gap-1 rounded-lg bg-muted p-1 sm:w-fit">
        {TABS.map((item) => (
          <Link key={item.tab} href={adminPath(slug, `/sites/${site.id}${item.path}`)} aria-current={item.tab === tab ? "page" : undefined} className={TAB_LINK}>
            {item.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
