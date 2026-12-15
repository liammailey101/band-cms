import type { PlatformRole } from "../../db/schema";

export type PlatformNavIcon = "overview" | "workspaces" | "help" | "ai" | "business" | "log" | "staff";

export type PlatformNavItem = { label: string; href: string; icon: PlatformNavIcon; current: boolean };

type Entry = { label: string; href: string; icon: PlatformNavIcon; ownersOnly?: boolean };

/** Every Platform admin screen in the sidebar, in order. */
const ENTRIES: Entry[] = [
  { label: "Overview", href: "/", icon: "overview" },
  { label: "Workspaces", href: "/workspaces", icon: "workspaces" },
  { label: "Help requests", href: "/help-requests", icon: "help" },
  { label: "AI spend", href: "/ai-spend", icon: "ai", ownersOnly: true },
  { label: "Business numbers", href: "/business", icon: "business", ownersOnly: true },
  { label: "Platform log", href: "/log", icon: "log" },
  { label: "Platform staff", href: "/staff", icon: "staff", ownersOnly: true },
];

/** The sidebar's items for this role, with the one the path is in marked current. */
export function platformNav({ path, role }: { path: string; role: PlatformRole }): PlatformNavItem[] {
  const items = ENTRIES.filter((entry) => !entry.ownersOnly || role === "owner");
  const current = items
    .filter((item) => (item.href === "/" ? path === "/" : path === item.href || path.startsWith(`${item.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return items.map(({ label, href, icon }) => ({ label, href, icon, current: href === current?.href }));
}
