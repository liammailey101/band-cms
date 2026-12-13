import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { countPageView } from "@/analytics/count-page-view";
import { getRequestedPage, siteNotFoundPage } from "@/sites/current-site";
import { SiteDocument } from "@/sites/site-document";

type Props = { params: Promise<{ path?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The query string, for filters visitors choose (such as the gig archive's year). */
async function searchOf(searchParams: Props["searchParams"]) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") query.set(key, value);
  return query.toString();
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const requested = await getRequestedPage((await params).path, await searchOf(searchParams));
  if (!requested) {
    const notFound = await siteNotFoundPage();
    return { title: notFound ? (notFound.page.seoTitle ?? notFound.page.title) : "Not found" };
  }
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
 * preview, with its Components' data already loaded (src/sites/site-document.tsx).
 * Nothing there: the Site's own Page not found (./not-found.tsx).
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
  const address = `/${(path ?? []).map(encodeURIComponent).join("/")}`;
  await countPageView(requested, address, search);
  const here = `${address}${search ? `?${search}` : ""}`;
  return <SiteDocument requested={requested} here={here} />;
}
