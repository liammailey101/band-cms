"use client";

import {
  ChartColumnIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CreditCardIcon,
  Disc3Icon,
  FileSpreadsheetIcon,
  FilesIcon,
  FilmIcon,
  HeartIcon,
  HistoryIcon,
  ImageIcon,
  ImagesIcon,
  InboxIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  MailIcon,
  MessageSquareQuoteIcon,
  MusicIcon,
  NewspaperIcon,
  PaletteIcon,
  QuoteIcon,
  RefreshCwIcon,
  Share2Icon,
  ShieldCheckIcon,
  SignpostIcon,
  SparklesIcon,
  TicketIcon,
  UserCogIcon,
  UserRoundIcon,
  UsersIcon,
  WandSparklesIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { NavGroup, NavIcon } from "./admin-nav";

const ICONS: Record<NavIcon, LucideIcon> = {
  overview: LayoutDashboardIcon,
  "new-site": SparklesIcon,
  pages: FilesIcon,
  theme: PaletteIcon,
  design: WandSparklesIcon,
  legal: ShieldCheckIcon,
  redirects: SignpostIcon,
  media: ImagesIcon,
  news: NewspaperIcon,
  gigs: TicketIcon,
  releases: Disc3Icon,
  photos: ImageIcon,
  videos: FilmIcon,
  songs: MusicIcon,
  import: FileSpreadsheetIcon,
  sync: RefreshCwIcon,
  profile: UserRoundIcon,
  lineup: UsersIcon,
  press: QuoteIcon,
  fans: HeartIcon,
  presale: KeyRoundIcon,
  mailing: MailIcon,
  social: Share2Icon,
  enquiries: InboxIcon,
  stories: MessageSquareQuoteIcon,
  approvals: CircleCheckIcon,
  staff: UserCogIcon,
  billing: CreditCardIcon,
  analytics: ChartColumnIcon,
  history: HistoryIcon,
};

/** Where this browser remembers which groups Staff closed. */
const CLOSED_KEY = "bc-admin-nav-closed";

function closedGroups(): string[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(CLOSED_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((label): label is string => typeof label === "string") : [];
  } catch {
    return [];
  }
}

const LINK =
  "flex h-9 items-center gap-2.5 rounded-md px-2 text-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground";

/**
 * The sidebar's links in their groups. Each named group opens and closes from its heading, remembered by
 * this browser; the group holding the current screen is always open (its heading is plain text). Without
 * JavaScript every group is open. When the list scrolls, a fade at its foot says there is more below.
 */
export function SidebarNav({ groups }: { groups: NavGroup[] }) {
  const [closed, setClosed] = useState<string[]>([]);
  const [moreBelow, setMoreBelow] = useState(false);
  const list = useRef<HTMLElement>(null);

  useEffect(() => setClosed(closedGroups()), []);

  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const look = () => setMoreBelow(element.scrollTop + element.clientHeight < element.scrollHeight - 4);
    look();
    element.addEventListener("scroll", look, { passive: true });
    const resized = new ResizeObserver(look);
    resized.observe(element);
    return () => {
      element.removeEventListener("scroll", look);
      resized.disconnect();
    };
  }, []);

  function toggle(label: string) {
    const next = closed.includes(label) ? closed.filter((other) => other !== label) : [...closed, label];
    setClosed(next);
    try {
      window.localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    } catch {
      // Not remembered (storage off): the group still opens and closes.
    }
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <nav ref={list} aria-label="Admin" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((group) => {
          const holdsCurrent = group.items.some((item) => item.current);
          const open = !group.label || holdsCurrent || !closed.includes(group.label);
          const key = (group.label ?? "top").toLowerCase().replace(/[^a-z0-9]+/g, "-");
          const headingId = `nav-${key}`;
          const listId = `nav-${key}-links`;
          return (
            <div key={group.label ?? "top"} className="mt-3 first:mt-1">
              {group.label ? (
                <div id={headingId} className="text-xs font-medium text-muted-foreground">
                  {holdsCurrent ? (
                    <span className="flex h-7 items-center px-2">{group.label}</span>
                  ) : (
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={listId}
                      onClick={() => toggle(group.label!)}
                      className="flex h-7 w-full items-center justify-between rounded-md px-2 text-left hover:bg-muted hover:text-foreground"
                    >
                      {group.label}
                      <ChevronDownIcon aria-hidden="true" className={`size-3.5 transition-transform ${open ? "" : "-rotate-90"}`} />
                    </button>
                  )}
                </div>
              ) : null}
              <ul id={listId} hidden={!open} className="grid gap-0.5" aria-labelledby={group.label ? headingId : undefined}>
                {group.items.map((item) => {
                  const Icon = ICONS[item.icon];
                  return (
                    <li key={item.href}>
                      <Link href={item.href} aria-current={item.current ? "page" : undefined} className={LINK}>
                        <Icon aria-hidden="true" strokeWidth={1.75} className="size-[18px] shrink-0" />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div
        aria-hidden="true"
        hidden={!moreBelow}
        className="pointer-events-none absolute inset-x-0 bottom-0 h-12 border-b"
        style={{ background: "linear-gradient(to top, var(--card), transparent)" }}
      />
    </div>
  );
}
