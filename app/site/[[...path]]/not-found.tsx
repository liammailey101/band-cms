import { headers } from "next/headers";
import { REQUESTED_PATH_HEADER } from "@/routing/route-request";
import { getRequestedPage } from "@/sites/current-site";
import { NOT_FOUND_PATH } from "@/sites/resolve-path";
import { SiteDocument } from "@/sites/site-document";

/**
 * What a Site shows, with a 404, at an address with nothing there: its own
 * live Page at /not-found, in its Site frame, when it has one; otherwise a
 * plain note.
 */
export default async function SiteNotFound() {
  const requested = await getRequestedPage(NOT_FOUND_PATH.slice(1).split("/"));
  if (requested && !("redirect" in requested) && !requested.isPreview) {
    return (
      <>
        <title>{requested.page.seoTitle ?? requested.page.title}</title>
        <meta name="robots" content="noindex" />
        <SiteDocument requested={requested} here={(await headers()).get(REQUESTED_PATH_HEADER) ?? "/"} />
      </>
    );
  }
  return (
    <main>
      <title>Not found</title>
      <h1>Page not found</h1>
      <p>There is no page at this address.</p>
    </main>
  );
}
