import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { resolveMedia, type MediaLookup } from "@/components/media";
import { ConsentBanner, CookieSettingsLink } from "@/components/consent-banner";
import { PageView } from "@/components/page-view";
import { mediaIdsOf } from "@/components/registry";
import { loadArtistMedia } from "@/media/media";
import { getDb } from "@/db/client";
import { getRequestedPage } from "@/sites/current-site";
import { fontCssOrigin } from "@/themes/fonts";
import { siteStylesheet } from "@/themes/stylesheet";
import { loadSiteTheme } from "@/themes/themes";
import { fontStylesheetUrl } from "@/themes/tokens";

type Props = { params: Promise<{ path?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The query string, for filters visitors choose (such as the gig archive's year). */
async function searchOf(searchParams: Props["searchParams"]) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") query.set(key, value);
  return query.toString();
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const requested = await getRequestedPage((await params).path, await searchOf(searchParams));
  if (!requested) return { title: "Not found" };
  if ("redirect" in requested) return {};
  const { page, isPreview } = requested;
  return {
    title: page.seoTitle ?? page.title,
    description: page.seoDescription ?? undefined,
    // Previews are private: keep them out of search engines and away from referrers.
    ...(isPreview
      ? { robots: { index: false, follow: false }, referrer: "no-referrer" as const }
      : page.hideFromSearch
        ? { robots: { index: false, follow: true } }
        : {}),
  };
}

/**
 * Every Site's every Page: the host name picks the Site, the path picks the
 * Page, a page of its lists, a Content item's Detail layout, or a private
 * preview, with its Components' data already loaded. The Site's
 * stylesheet comes with it: the published Theme for visitors, unpublished
 * Theme changes in previews.
 */
export default async function SitePage({ params, searchParams }: Props) {
  const path = (await params).path;
  const search = await searchOf(searchParams);
  // The same arguments as generateMetadata's, so the request loads the Page once.
  const requested = await getRequestedPage(path, search);
  if (!requested) notFound();
  // An old address: on to where it is now (308).
  // A query the visitor brought (such as ?page=2) goes with them, unless the new address sets its own.
  if ("redirect" in requested) permanentRedirect(search && !requested.redirect.includes("?") ? `${requested.redirect}?${search}` : requested.redirect);
  const here = `/${(path ?? []).map(encodeURIComponent).join("/")}${search ? `?${search}` : ""}`;
  // Previews are for Staff; visitors see the banner until they choose.
  const banner = !requested.isPreview && requested.consent === null ? <ConsentBanner returnPath={here} /> : null;
  const { tokens, customCss } = await loadSiteTheme(getDb(), requested.siteId, { preview: requested.isPreview });
  const fonts = fontStylesheetUrl(tokens, fontCssOrigin());
  const found = await loadArtistMedia(getDb(), requested.artistId, mediaIdsOf(requested.page));
  const media: MediaLookup = (id) => {
    const item = typeof id === "string" ? found.get(id) : undefined;
    return item ? resolveMedia(item) : null;
  };
  return (
    <>
      {fonts ? <link rel="stylesheet" href={fonts} precedence="default" /> : null}
      <style href={`site-${requested.siteId}`} precedence="default">
        {siteStylesheet({ tokens, customCss })}
      </style>
      <PageView page={requested.page} media={media} data={requested.data} banner={banner} after={requested.isPreview ? null : <CookieSettingsLink />} hooks={requested.hooks} />
    </>
  );
}
