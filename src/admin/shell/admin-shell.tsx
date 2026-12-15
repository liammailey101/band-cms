import {
  ChevronsUpDownIcon,
  CircleCheckIcon,
  Disc3Icon,
  FilmIcon,
  FileSpreadsheetIcon,
  HeartIcon,
  KeyRoundIcon,
  MessageSquareQuoteIcon,
  FilesIcon,
  ImageIcon,
  ImagesIcon,
  InboxIcon,
  LayoutDashboardIcon,
  SparklesIcon,
  MailIcon,
  Share2Icon,
  MusicIcon,
  NewspaperIcon,
  PaletteIcon,
  QuoteIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  SignpostIcon,
  ChartColumnIcon,
  TicketIcon,
  UserCogIcon,
  UserRoundIcon,
  UsersIcon,
  CreditCardIcon,
  type LucideIcon,
  SearchIcon,
  LifeBuoyIcon,
  HistoryIcon,
} from "lucide-react";
import Link from "next/link";
import { Input } from "../ui/input";
import type { ReactNode } from "react";
import type { ArtistAccess } from "../permissions";
import { adminPath } from "../paths";
import { THEME_PREFERENCES, type ThemePreference } from "../theme-preference";
import { adminNav, artistHref, type NavArtist, type NavIcon } from "./admin-nav";
import { WorkspaceMark } from "../components/workspace-mark";
import { Disclosure } from "./disclosure";
import { ShellFrame } from "./shell-frame";

const ICONS: Record<NavIcon, LucideIcon> = {
  overview: LayoutDashboardIcon,
  "new-site": SparklesIcon,
  pages: FilesIcon,
  theme: PaletteIcon,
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

const THEME_NAMES: Record<ThemePreference, string> = { light: "Light", dark: "Dark", system: "System" };

type Props = {
  slug: string;
  path: string;
  workspace: { name: string };
  staff: { name: string; email: string; isOwner: boolean };
  theme: ThemePreference;
  artists: { id: string; name: string; access: ArtistAccess }[];
  artist: NavArtist | null;
  /** Whether the screen is about the Artist, so the breadcrumb names it. */
  artistInPath: boolean;
  /** The Page or Content item the screen is about, so the breadcrumb ends with its name. */
  item?: { label: string; href: string } | null;
  approves: boolean;
  makesSites?: boolean;
  /** Over every screen, in the sticky top bar: the View as banner. */
  banner?: ReactNode;
  children: ReactNode;
};

/**
 * Every signed-in admin screen's app shell (issue #58, "Studio"): a sidebar
 * with the Workspace, an Artist switcher and the navigation grouped as Site,
 * Content and Workspace, the signed-in Staff member's menu (theme, sign out),
 * and a top bar with where you are.
 */
export function AdminShell({ slug, path, workspace, staff, theme, artists, artist, artistInPath, item = null, approves, makesSites = false, banner, children }: Props) {
  const groups = adminNav({ path, slug, isOwner: staff.isOwner, approves, makesSites, artist });
  const current = groups.flatMap((g) => g.items).find((item) => item.current);
  const site = artist?.sites.find((s) => s.id === artist.siteId) ?? null;

  const sidebar = (
    <>
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <WorkspaceMark name={workspace.name} />
        <Link href={adminPath(slug)} className="truncate font-heading text-[15px] font-semibold">
          {workspace.name}
        </Link>
      </div>

      {artists.length > 0 ? (
        <div className="px-3 pb-2">
          <Disclosure
            className="flex h-10 w-full items-center gap-2 rounded-lg border border-input bg-card px-3 text-left hover:bg-muted"
            panelClassName="absolute inset-x-0 top-11 z-50 max-h-80 overflow-auto rounded-lg border bg-popover p-1 shadow-popover"
            label={
              <>
                <span className="min-w-0 flex-1 truncate">
                  <span className="sr-only">Artist: </span>
                  {artist ? artist.name : "Choose an Artist"}
                </span>
                <ChevronsUpDownIcon aria-hidden="true" className="size-4 text-muted-foreground" />
              </>
            }
          >
            <ul aria-label="Switch Artist">
              {artists.map((a) => (
                <li key={a.id}>
                  <Link
                    href={artistHref(slug, a)}
                    aria-current={a.id === artist?.id ? "true" : undefined}
                    className="flex h-9 items-center rounded-md px-2 hover:bg-muted aria-[current]:bg-accent aria-[current]:text-accent-foreground"
                  >
                    {a.name}
                  </Link>
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      ) : null}

      <nav aria-label="Admin" className="flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((group) => (
          <div key={group.label ?? "top"} className="mt-3 first:mt-1">
            {group.label ? (
              <p id={`nav-${group.label}`} className="px-2 pb-1 text-xs font-medium text-muted-foreground">
                {group.label}
              </p>
            ) : null}
            <ul className="grid gap-0.5" aria-labelledby={group.label ? `nav-${group.label}` : undefined}>
              {group.items.map((item) => {
                const Icon = ICONS[item.icon];
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={item.current ? "page" : undefined}
                      className="flex h-9 items-center gap-2.5 rounded-md px-2 text-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground"
                    >
                      <Icon aria-hidden="true" strokeWidth={1.75} className="size-[18px] shrink-0" />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="px-3 pb-2">
        <Link
          href={`${adminPath(slug, "/help")}?from=${encodeURIComponent(path)}`}
          aria-current={path.startsWith(adminPath(slug, "/help")) ? "page" : undefined}
          className="flex h-9 items-center gap-2.5 rounded-md px-2 text-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground"
        >
          <LifeBuoyIcon aria-hidden="true" strokeWidth={1.75} className="size-[18px] shrink-0" />
          Get help
        </Link>
      </div>

      <div className="border-t p-3">
        <Disclosure
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted"
          panelClassName="absolute inset-x-0 bottom-full z-50 mb-2 grid gap-3 rounded-lg border bg-popover p-3 shadow-popover"
          label={
            <span className="grid min-w-0">
              <span className="truncate font-medium">{staff.name}</span>
              <span className="truncate text-xs text-muted-foreground">{`Signed in as ${staff.email}`}</span>
            </span>
          }
        >
          <form method="post" action={adminPath(slug, "/theme-preference")} className="grid gap-1.5">
            <input type="hidden" name="back" value={path} />
            <p id="theme-choice" className="text-xs font-medium text-muted-foreground">
              Theme
            </p>
            <div role="group" aria-labelledby="theme-choice" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              {THEME_PREFERENCES.map((choice) => (
                <button
                  key={choice}
                  type="submit"
                  name="theme"
                  value={choice}
                  aria-pressed={theme === choice}
                  className="h-9 rounded-md text-xs hover:bg-card aria-pressed:bg-card aria-pressed:font-medium aria-pressed:ring-1 aria-pressed:ring-border"
                >
                  {THEME_NAMES[choice]}
                </button>
              ))}
            </div>
          </form>
          <form method="post" action={adminPath(slug, "/sign-out")}>
            <button type="submit" className="flex h-9 w-full items-center rounded-md px-2 text-left hover:bg-muted">
              Sign out
            </button>
          </form>
        </Disclosure>
      </div>
    </>
  );

  const crumbs = [
    { label: workspace.name, href: adminPath(slug) },
    ...(artist && artistInPath ? [{ label: artist.name, href: artistHref(slug, artist) }] : []),
    ...(site ? [{ label: site.name, href: adminPath(slug, `/sites/${site.id}`) }] : []),
    ...(current && current.href !== adminPath(slug) ? [{ label: current.label, href: current.href }] : []),
    ...(item ? [item] : []),
  ].filter((crumb, i, all) => all.findIndex((other) => other.href === crumb.href) === i);
  const topBar = (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
        {crumbs.map((crumb, i) => (
          <li key={crumb.href + i} className="flex min-w-0 items-center gap-1.5">
            {i > 0 ? <span aria-hidden="true">/</span> : null}
            {i === crumbs.length - 1 ? (
              <span aria-current="page" className="truncate font-medium text-foreground">
                {crumb.label}
              </span>
            ) : (
              <Link href={crumb.href} className="truncate hover:text-foreground hover:underline">
                {crumb.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );

  const search = (
    <form method="get" action={adminPath(slug, "/search")} role="search" className="ml-auto hidden w-64 shrink-0 sm:block">
      <label htmlFor="admin-search" className="sr-only">
        Search Pages and Content
      </label>
      <div className="relative">
        <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="admin-search" type="search" name="q" maxLength={200} placeholder="Search Pages and Content" className="h-9 bg-background pl-8" />
      </div>
    </form>
  );
  const searchLink = (
    <Link href={adminPath(slug, "/search")} className="ml-auto inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted sm:hidden">
      <SearchIcon aria-hidden="true" className="size-[18px]" />
      <span className="sr-only">Search</span>
    </Link>
  );

  return (
    <ShellFrame sidebar={sidebar} topBar={<>{topBar}{search}{searchLink}</>} banner={banner}>
      {children}
    </ShellFrame>
  );
}
