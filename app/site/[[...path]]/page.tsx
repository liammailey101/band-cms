import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resolveMedia, type MediaLookup } from "@/components/media";
import { loadPageData } from "@/components/page-data";
import { PageView } from "@/components/page-view";
import { pageNumberOutOfRange } from "@/components/paging";
import { log } from "@/observability/log";
import { mediaIdsOf } from "@/components/registry";
import { loadArtistMedia } from "@/media/media";
import { getDb } from "@/db/client";
import { getRequestedPage } from "@/sites/current-site";
import { fontCssOrigin } from "@/themes/fonts";
import { siteStylesheet } from "@/themes/stylesheet";
import { loadSiteTheme } from "@/themes/themes";
import { fontStylesheetUrl } from "@/themes/tokens";

type Props = { params: Promise<{ path?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const requested = await getRequestedPage((await params).path);
  if (!requested) return { title: "Not found" };
  const { page, isPreview } = requested;
  return {
    title: page.seoTitle ?? page.title,
    description: page.seoDescription ?? undefined,
    // Previews are private: keep them out of search engines and away from referrers.
    ...(isPreview ? { robots: { index: false, follow: false }, referrer: "no-referrer" as const } : {}),
  };
}

/**
 * Every Site's every Page: the host name picks the Site, the path picks the
 * Page, a page of its lists, a Content item's Detail layout, or a private
 * preview. Components' data is loaded before rendering. The Site's
 * stylesheet comes with it: the published Theme for visitors, unpublished
 * Theme changes in previews.
 */
export default async function SitePage({ params }: Props) {
  const requested = await getRequestedPage((await params).path);
  if (!requested) notFound();
  const data = await loadPageData(requested.page, {
    db: getDb(),
    artistId: requested.artistId,
    siteId: requested.siteId,
    basePath: requested.basePath,
    pageNumber: requested.pageNumber,
    now: requested.now,
    detail: requested.detail,
    detailPatterns: requested.detailPatterns,
  });
  if (pageNumberOutOfRange(requested.pageNumber, data)) {
    log.info("site.page.not_found", { siteId: requested.siteId, reason: "page-number", pageNumber: requested.pageNumber });
    notFound();
  }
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
      <PageView page={requested.page} media={media} data={data} />
    </>
  );
}
