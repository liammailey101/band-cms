import type { ContentType } from "../../db/schema";
import { CONTENT_TYPES } from "../content-types";
import { roleAllows, type ArtistAccess } from "../permissions";

/** One link in the admin sidebar. `current` marks the screen being shown (or the section it belongs to). */
export type NavItem = { label: string; href: string; icon: NavIcon; current: boolean };
export type NavGroup = { label: string | null; items: NavItem[] };
export type NavIcon =
  | "overview"
  | "new-site"
  | "pages"
  | "theme"
  | "design"
  | "legal"
  | "redirects"
  | "media"
  | "news"
  | "gigs"
  | "releases"
  | "photos"
  | "videos"
  | "songs"
  | "import"
  | "sync"
  | "profile"
  | "lineup"
  | "press"
  | "fans"
  | "presale"
  | "mailing"
  | "social"
  | "enquiries"
  | "stories"
  | "approvals"
  | "staff"
  | "billing"
  | "analytics"
  | "history";

/** The Artist the admin is working on, with its Sites, and the Site in view if any. */
export type NavArtist = { id: string; name: string; access: ArtistAccess; sites: { id: string; name: string }[]; siteId: string | null };

type NavInput = {
  /** The admin path asked for, such as "/midnight-mango/artists/<id>/gigs/<gig>". */
  path: string;
  slug: string;
  isOwner: boolean;
  approves: boolean;
  /** May start a New Site wizard. */
  makesSites?: boolean;
  artist: NavArtist | null;
};

/**
 * The sidebar's groups for one screen: Overview; the current Artist's Site (Pages, Look, Design with AI,
 * Analytics, Privacy and cookies, Redirects), Content, Artist (Profile, Line-up, Press quotes, Media
 * library), Fan club, Inbox and Connections (Social accounts, Bandsintown, Mailing list, Import); and the
 * Workspace (Approvals, Staff and roles, Analytics, Billing). Each Staff member sees only what their role allows.
 */
export function adminNav({ path, slug, isOwner, approves, makesSites = false, artist }: NavInput): NavGroup[] {
  const base = `/${slug}`;
  const draft: { group: string | null; label: string; href: string; icon: NavIcon }[] = [{ group: null, label: "Overview", href: base, icon: "overview" }];
  if (makesSites) draft.push({ group: null, label: "New Site", href: `${base}/new-site`, icon: "new-site" });
  if (artist) {
    const at = `${base}/artists/${artist.id}`;
    const site = artist.sites.find((s) => s.id === artist.siteId) ?? artist.sites[0];
    const designs = site && roleAllows(artist.access, "edit-design");
    if (designs) {
      draft.push(
        { group: "Site", label: "Pages", href: `${base}/sites/${site.id}`, icon: "pages" },
        { group: "Site", label: "Look", href: `${base}/sites/${site.id}/look`, icon: "theme" },
        { group: "Site", label: "Design with AI", href: `${base}/sites/${site.id}/design`, icon: "design" },
      );
    }
    if (site && roleAllows(artist.access, "view-analytics")) draft.push({ group: "Site", label: "Analytics", href: `${base}/sites/${site.id}/analytics`, icon: "analytics" });
    if (designs) {
      draft.push(
        { group: "Site", label: "Privacy and cookies", href: `${base}/sites/${site.id}/legal`, icon: "legal" },
        { group: "Site", label: "Redirects", href: `${base}/sites/${site.id}/redirects`, icon: "redirects" },
      );
    }
    if (roleAllows(artist.access, "edit-content")) {
      draft.push(
        { group: "Content", label: "News", href: `${at}/news`, icon: "news" },
        { group: "Content", label: "Gigs", href: `${at}/gigs`, icon: "gigs" },
        { group: "Content", label: "Releases", href: `${at}/releases`, icon: "releases" },
        { group: "Content", label: "Photo galleries", href: `${at}/photo-galleries`, icon: "photos" },
        { group: "Content", label: "Video galleries", href: `${at}/video-galleries`, icon: "videos" },
        { group: "Content", label: "Songs", href: `${at}/songs`, icon: "songs" },
      );
    }
    if (roleAllows(artist.access, "edit-live-content")) {
      draft.push(
        { group: "Artist", label: "Profile", href: `${at}/profile`, icon: "profile" },
        { group: "Artist", label: "Line-up", href: `${at}/lineup`, icon: "lineup" },
        { group: "Artist", label: "Press quotes", href: `${at}/press`, icon: "press" },
      );
    }
    if (roleAllows(artist.access, "use-media")) draft.push({ group: "Artist", label: "Media library", href: `${at}/media`, icon: "media" });
    if (roleAllows(artist.access, "view-fans")) draft.push({ group: "Fan club", label: "Fans", href: `${at}/fans`, icon: "fans" });
    if (roleAllows(artist.access, "approve-content")) draft.push({ group: "Fan club", label: "Fan stories", href: `${at}/fan-stories`, icon: "stories" });
    if (roleAllows(artist.access, "manage-presale-codes")) draft.push({ group: "Fan club", label: "Presale codes", href: `${at}/presale-codes`, icon: "presale" });
    if (roleAllows(artist.access, "view-enquiries")) draft.push({ group: "Inbox", label: "Enquiries", href: `${at}/enquiries`, icon: "enquiries" });
    if (roleAllows(artist.access, "manage-social")) draft.push({ group: "Connections", label: "Social accounts", href: `${at}/social`, icon: "social" });
    if (roleAllows(artist.access, "manage-gig-sync")) draft.push({ group: "Connections", label: "Bandsintown", href: `${at}/bandsintown`, icon: "sync" });
    if (roleAllows(artist.access, "manage-mailing-list")) draft.push({ group: "Connections", label: "Mailing list", href: `${at}/mailing-list`, icon: "mailing" });
    if (roleAllows(artist.access, "edit-content")) draft.push({ group: "Connections", label: "Import", href: `${at}/import`, icon: "import" });
  }
  if (approves) draft.push({ group: "Workspace", label: "Approvals", href: `${base}/approvals`, icon: "approvals" });
  if (isOwner) draft.push({ group: "Workspace", label: "Staff and roles", href: `${base}/staff`, icon: "staff" });
  if (isOwner) draft.push({ group: "Workspace", label: "Analytics", href: `${base}/analytics`, icon: "analytics" });
  if (isOwner) draft.push({ group: "Workspace", label: "Billing", href: `${base}/billing`, icon: "billing" });
  if (isOwner) draft.push({ group: "Workspace", label: "Changes by Band CMS", href: `${base}/band-cms-changes`, icon: "history" });

  // The current item is the longest link the path starts with; Overview only on the home screen itself.
  // A Page's builder (/pages/<id>) belongs under its Site's Pages.
  const inPages = path.startsWith(`${base}/pages/`);
  const matches = draft.filter((item) =>
    item.href === base ? path === base : path === item.href || path.startsWith(`${item.href}/`) || (inPages && item.label === "Pages"),
  );
  const current = matches.sort((a, b) => b.href.length - a.href.length)[0];
  const groups: NavGroup[] = [];
  for (const item of draft) {
    let group = groups.find((g) => g.label === item.group);
    if (!group) groups.push((group = { label: item.group, items: [] }));
    group.items.push({ label: item.label, href: item.href, icon: item.icon, current: item === current });
  }
  return groups;
}

/** Where the Artist switcher takes a Staff member: the Artist's own page for owners, else the first screen their role opens. */
export function artistHref(slug: string, artist: { id: string; access: ArtistAccess }) {
  const at = `/${slug}/artists/${artist.id}`;
  if (artist.access.role === "owner") return at;
  if (roleAllows(artist.access, "edit-content")) return `${at}/news`;
  return `${at}/media`;
}

/** Which Artist, Site or Page an admin path is about, so the shell can show that Artist's navigation. */
export function pathSubject(path: string, slug: string): { kind: "artist" | "site" | "page"; id: string } | null {
  const match = new RegExp(`^/${slug.replace(/[^a-z0-9-]/gi, "")}/(artists|sites|pages)/([0-9a-f-]{36})(?:/|$)`, "i").exec(path);
  if (!match) return null;
  const kind = match[1] === "artists" ? "artist" : match[1] === "sites" ? "site" : "page";
  return { kind, id: match[2].toLowerCase() };
}

/** The one item an admin path is about (a Page, or one Content item such as a Gig), so the breadcrumb can end with its name. */
export function pathItem(path: string, slug: string): { kind: "page"; id: string; href: string } | { kind: ContentType; id: string; href: string } | null {
  const at = `/${slug.replace(/[^a-z0-9-]/gi, "")}`;
  const page = new RegExp(`^${at}/pages/([0-9a-f-]{36})(?:/|$)`, "i").exec(path);
  if (page) return { kind: "page", id: page[1].toLowerCase(), href: `${at}/pages/${page[1].toLowerCase()}` };
  const item = new RegExp(`^${at}/artists/([0-9a-f-]{36})/([a-z-]+)/([0-9a-f-]{36})(?:/|$)`, "i").exec(path);
  if (!item) return null;
  const type = (Object.keys(CONTENT_TYPES) as ContentType[]).find((t) => CONTENT_TYPES[t].section === item[2]);
  return type ? { kind: type, id: item[3].toLowerCase(), href: `${at}/artists/${item[1].toLowerCase()}/${item[2]}/${item[3].toLowerCase()}` } : null;
}
