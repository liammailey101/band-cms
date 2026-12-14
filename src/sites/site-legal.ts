import { checkFields } from "@/admin/forms/problems";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { siteHasPlus } from "../billing/plus-check";
import { parseEmbed, streamingPlayer, type EmbedPlayer } from "../components/embeds";
import type { Db } from "../db/client";
import { artists, componentInstances, pages, releases, siteLegal, sites, videoGalleries, workspaces, type MailingListProvider } from "../db/schema";
import { liveMailingList } from "../mailing/mailing-lists";
import { isEmailAddress } from "../fans/fan-sign-in";
import { log } from "../observability/log";
import { fontCssOrigin } from "../themes/fonts";
import { loadSiteTheme } from "../themes/themes";
import { fontStylesheetUrl } from "../themes/tokens";
import { legalDocumentAt, LEGAL_DOCUMENTS, LEGAL_PATHS, LEGAL_TITLES, type LegalDocument } from "./legal-documents";

export { legalDocumentAt, LEGAL_DOCUMENTS, LEGAL_PATHS, LEGAL_TITLES, type LegalDocument };

/**
 * Every Site's privacy notice, cookie page and accessibility statement,
 * generated when they are shown from the Site's legal settings (who runs it,
 * how to reach them) and the services its live Pages use right now, so they
 * never fall behind the Site. Shown at /privacy, /cookies and /accessibility
 * unless the Site has its own Page there.
 */

/**
 * A third party the Site's visitors' browsers talk to. `consent` marks
 * those that set cookies or track, so load only once a visitor accepts.
 */
export type SiteService = { name: string; purpose: string; consent: boolean; outsideUk?: boolean };

/** Everything the generated pages say about one Site. */
export type SiteLegalInfo = {
  siteName: string;
  ownerName: string;
  contactEmail: string;
  postalAddress: string;
  /** When the settings were last saved, or null if never. */
  updatedAt: Date | null;
  services: SiteService[];
  /** Whether the Site has a Fan club (any Fan club Component on a live Page). */
  fanClub: boolean;
  /** Whether a live Page has an Enquiry form. */
  enquiryForms: boolean;
  /** Whether the Site counts visits (Site analytics, while it has Plus). */
  analytics: boolean;
};

const FAN_CLUB_TYPES = ["fan-club", "membership-card", "presale-codes", "fan-invite", "fan-stories"];
const VIDEO_GALLERY_TYPES = ["video-gallery"];

const PLAYERS: Record<EmbedPlayer["provider"], SiteService> = {
  youtube: { name: "YouTube (Google)", purpose: "Plays videos on this Site. The player sets cookies and may record what you watch.", consent: true, outsideUk: true },
  vimeo: { name: "Vimeo", purpose: "Plays videos on this Site. The player sets cookies.", consent: true, outsideUk: true },
  spotify: { name: "Spotify", purpose: "Plays music on this Site. The player sets cookies.", consent: true, outsideUk: true },
  bandcamp: { name: "Bandcamp", purpose: "Plays music on this Site. The player sets cookies.", consent: true, outsideUk: true },
};

const APPLE_MUSIC: SiteService = { name: "Apple Music (Apple)", purpose: "Plays music on this Site. The player sets cookies.", consent: true, outsideUk: true };

const MAILING_SERVICES: Record<MailingListProvider, SiteService> = {
  mailchimp: { name: "Mailchimp (Intuit)", purpose: "Keeps the mailing list and sends its emails, if you sign up.", consent: false, outsideUk: true },
  kit: { name: "Kit", purpose: "Keeps the mailing list and sends its emails, if you sign up.", consent: false, outsideUk: true },
};

/** The third parties the Site's live Pages use now, in a fixed order. */
async function detectServices(db: Db, site: { id: string; artistId: string }) {
  const placed = await db
    .select({ type: componentInstances.type, props: componentInstances.props })
    .from(componentInstances)
    .innerJoin(pages, eq(pages.id, componentInstances.pageId))
    .where(and(eq(pages.siteId, site.id), isNotNull(pages.publishedAt)));
  const types = new Set(placed.map((component) => component.type));
  const players = new Set<EmbedPlayer["provider"]>();
  for (const component of placed) {
    if (component.type !== "embed") continue;
    const address = (component.props as { address?: unknown }).address;
    const player = typeof address === "string" ? parseEmbed(address) : null;
    if (player) players.add(player.provider);
  }
  // Release players (src/components/releases.tsx) open the Artist's live Releases on the services that have a player.
  let appleMusic = false;
  if (placed.some((component) => component.type === "release-links" && (component.props as { layout?: unknown }).layout === "players")) {
    const live = await db.select({ links: releases.streamingLinks }).from(releases).where(and(eq(releases.artistId, site.artistId), isNotNull(releases.publishedAt)));
    for (const { links } of live) {
      for (const [service, link] of Object.entries(links)) {
        if (!link || !streamingPlayer(service, link)) continue;
        if (service === "spotify") players.add("spotify");
        if (service === "apple-music") appleMusic = true;
      }
    }
  }
  if (VIDEO_GALLERY_TYPES.some((type) => types.has(type))) {
    const sources = await db.execute<{ source: string }>(sql`
      select distinct video->>'source' as source
      from ${videoGalleries}, jsonb_array_elements(${videoGalleries.videos}) as video
      where ${videoGalleries.artistId} = ${site.artistId} and ${videoGalleries.publishedAt} is not null`);
    for (const { source } of sources.rows) if (source === "youtube" || source === "vimeo") players.add(source);
  }

  const { tokens, customCss } = await loadSiteTheme(db, site.id);
  const services: SiteService[] = [];
  if (fontStylesheetUrl(tokens, fontCssOrigin(), customCss)) {
    services.push({ name: "Bunny Fonts", purpose: "Serves this Site's fonts. It sees your IP address but sets no cookies.", consent: false });
  }
  for (const provider of ["youtube", "vimeo", "spotify", "bandcamp"] as const) if (players.has(provider)) services.push(PLAYERS[provider]);
  if (appleMusic) services.push(APPLE_MUSIC);
  const list = types.has("mailing-list") ? await liveMailingList(db, site.artistId) : null;
  if (list) services.push(MAILING_SERVICES[list.provider]);
  return { services, fanClub: FAN_CLUB_TYPES.some((type) => types.has(type)), enquiryForms: types.has("enquiry-form") };
}

/** "Name: what for" lines from the settings, as services. */
function otherServices(text: string): SiteService[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const at = line.indexOf(":");
      return at > 0
        ? { name: line.slice(0, at).trim(), purpose: line.slice(at + 1).trim(), consent: false }
        : { name: line, purpose: "", consent: false };
    });
}

/** What the Site's generated pages say, as of now. Until its settings are saved, the Workspace is named as the owner. */
export async function legalForSite(db: Db, site: { id: string; artistId: string }): Promise<SiteLegalInfo> {
  const [[row], detected, analytics] = await Promise.all([
    db
      .select({ siteName: sites.name, workspaceName: workspaces.name, legal: siteLegal })
      .from(sites)
      .innerJoin(artists, eq(artists.id, sites.artistId))
      .innerJoin(workspaces, eq(workspaces.id, artists.workspaceId))
      .leftJoin(siteLegal, eq(siteLegal.siteId, sites.id))
      .where(eq(sites.id, site.id)),
    detectServices(db, site),
    siteHasPlus(db, site.id),
  ]);
  return {
    siteName: row?.siteName ?? "",
    ownerName: row?.legal?.ownerName || row?.workspaceName || "",
    contactEmail: row?.legal?.contactEmail ?? "",
    postalAddress: row?.legal?.postalAddress ?? "",
    updatedAt: row?.legal?.updatedAt ?? null,
    services: [...detected.services, ...otherServices(row?.legal?.otherServices ?? "")],
    fanClub: detected.fanClub,
    enquiryForms: detected.enquiryForms,
    analytics,
  };
}

async function siteOf(db: Db, actor: Actor, siteId: string) {
  const [site] = await db
    .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, artistId: sites.artistId })
    .from(sites)
    .innerJoin(artists, eq(artists.id, sites.artistId))
    .where(and(eq(sites.id, siteId), eq(artists.workspaceId, actor.workspaceId)));
  if (!site) throw new WorkspaceError("site-not-found");
  // Who runs the Site and how to reach them: set up with the Site, by its Designers and owners.
  await requireOnArtist(db, actor, site.artistId, "edit-design");
  return site;
}

/** The Site's legal settings as its Designers edit them, with the services found on its live Pages. */
export async function legalForDesign(db: Db, actor: Actor, siteId: string) {
  if (!isUuid(siteId)) throw new WorkspaceError("site-not-found");
  const site = await siteOf(db, actor, siteId);
  const [[settings], info] = await Promise.all([db.select().from(siteLegal).where(eq(siteLegal.siteId, site.id)), legalForSite(db, site)]);
  return {
    site,
    settings: { ownerName: settings?.ownerName ?? "", contactEmail: settings?.contactEmail ?? "", postalAddress: settings?.postalAddress ?? "", otherServices: settings?.otherServices ?? "" },
    info,
  };
}

const LIMITS = { ownerName: 200, contactEmail: 320, postalAddress: 500, otherServices: 2000 };

/** Save the Site's legal settings from its form. */
export async function saveLegal(db: Db, actor: Actor, siteId: string, form: FormData) {
  if (!isUuid(siteId)) throw new WorkspaceError("site-not-found");
  const site = await siteOf(db, actor, siteId);
  const field = (name: keyof typeof LIMITS) => {
    const value = form.get(name);
    const text = (typeof value === "string" ? value : "").replace(/\r\n/g, "\n").trim();
    if (text.length > LIMITS[name]) throw new WorkspaceError("legal-too-long", name);
    return text;
  };
  // Every field is checked, so a refused form lists all its problems at once.
  const values = checkFields({
    ownerName: () => field("ownerName"),
    contactEmail: () => {
      const email = field("contactEmail");
      if (email && !isEmailAddress(email)) throw new WorkspaceError("email-invalid", "contactEmail");
      return email;
    },
    postalAddress: () => field("postalAddress"),
    otherServices: () => field("otherServices"),
  });
  await db
    .insert(siteLegal)
    .values({ siteId: site.id, ...values })
    .onConflictDoUpdate({ target: siteLegal.siteId, set: { ...values, updatedAt: new Date() } });
  log.info("site.legal_saved", { artistId: site.artistId, siteId: site.id, staffId: actor.id });
}
