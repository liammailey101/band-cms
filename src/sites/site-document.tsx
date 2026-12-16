import { ConsentBanner, CookieSettingsLink } from "../components/consent-banner";
import { resolveMedia, type MediaLookup } from "../components/media";
import { AimPicker } from "../components/aim-picker";
import { platformDomain } from "../routing/platform-domain";
import { PageView } from "../components/page-view";
import { mediaIdsOf } from "../components/registry";
import { imageIdsIn } from "../components/rich-text";
import { getDb } from "../db/client";
import { loadArtistMedia } from "../media/media";
import { fontCssOrigin } from "../themes/fonts";
import { siteStylesheet } from "../themes/stylesheet";
import { loadSiteTheme } from "../themes/themes";
import { fontStylesheetUrl } from "../themes/tokens";
import type { RequestedPage } from "./current-site";
import { keptFor, PageCache } from "./page-cache";
import { hashedStylesheet, siteStylesheetHref } from "./site-stylesheet";

/** Live Themes, and the media live pages show, kept under their Artist's change count like the pages (#152). */
const themes = new PageCache<Awaited<ReturnType<typeof loadSiteTheme>>>(200);
const mediaSets = new PageCache<Awaited<ReturnType<typeof loadArtistMedia>>>(500);
const stylesheets = new PageCache<ReturnType<typeof hashedStylesheet>>(200);

/**
 * A Site Page as visitors get it: the Site's stylesheet (the published
 * Theme for visitors, unpublished Theme changes in previews), the Page in
 * its Site frame, and the cookie banner until the visitor chooses.
 * `here` is the address the visitor asked for, for the banner to return to.
 */
export async function SiteDocument({ requested, here }: { requested: RequestedPage; here: string }) {
  // Previews are for Staff; visitors see the banner until they choose.
  const banner =
    !requested.isPreview && requested.consent === null ? (
      <ConsentBanner returnPath={here} />
    ) : requested.isPreview && requested.previewNote ? (
      <aside className="bc-preview-note" aria-label="About this preview">
        <p>{requested.previewNote}</p>
      </aside>
    ) : null;
  const { cacheVersion, siteId, artistId } = requested;
  const now = new Date();
  const theme =
    requested.theme ??
    (cacheVersion === null
      ? await loadSiteTheme(getDb(), siteId, { preview: requested.isPreview })
      : await keptFor(themes, JSON.stringify([siteId, cacheVersion]), now, () => loadSiteTheme(getDb(), siteId)));
  const fonts = fontStylesheetUrl(theme.tokens, fontCssOrigin(), theme.customCss);
  // Visitors get the stylesheet by its own cached address (#149); previews show unpublished Theme changes inline.
  const cachedSheet = cacheVersion === null ? null : await keptFor(stylesheets, JSON.stringify([siteId, cacheVersion]), now, async () => hashedStylesheet(theme));
  // Media the Components' settings name, and photos in the rich text of what they loaded (a News post's body, a Song's notes...).
  const ids = [...new Set([...mediaIdsOf(requested.page), ...imageIdsIn(requested.data)])].sort();
  const found =
    cacheVersion === null
      ? await loadArtistMedia(getDb(), artistId, ids)
      : await keptFor(mediaSets, JSON.stringify([artistId, cacheVersion, ids]), now, () => loadArtistMedia(getDb(), artistId, ids));
  const extra = new Map((requested.media ?? []).map((item) => [item.id, item]));
  const media: MediaLookup = (id) => {
    if (typeof id !== "string") return null;
    const item = found.get(id);
    return item ? resolveMedia(item) : (extra.get(id) ?? null);
  };
  return (
    <>
      {fonts ? <link rel="stylesheet" href={fonts} precedence="default" /> : null}
      {cachedSheet ? (
        <link rel="stylesheet" href={siteStylesheetHref(cachedSheet.hash)} precedence="default" />
      ) : (
        <style href={`site-${requested.siteId}`} precedence="default">
          {siteStylesheet(theme)}
        </style>
      )}
      <PageView
        page={requested.page}
        media={media}
        data={requested.data}
        banner={banner}
        after={requested.isPreview ? null : <CookieSettingsLink withLegalLinks={requested.page.hideFrame ?? false} />}
        hooks={requested.hooks}
        aim={requested.aim ?? false}
      />
      {requested.aim ? <AimPicker platformDomain={platformDomain()} /> : null}
    </>
  );
}
