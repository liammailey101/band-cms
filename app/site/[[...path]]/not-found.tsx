import { headers } from "next/headers";
import { REQUESTED_PATH_HEADER } from "@/routing/route-request";
import { siteNotFoundPage } from "@/sites/current-site";
import { SiteDocument } from "@/sites/site-document";

/**
 * What a Site shows, with a 404, at an address with nothing there: its own
 * live Page at /not-found, in its Site frame, when it has one; otherwise a
 * plain note. Next.js adds the noindex.
 */
export default async function SiteNotFound() {
  const requested = await siteNotFoundPage();
  if (requested) return <SiteDocument requested={requested} here={(await headers()).get(REQUESTED_PATH_HEADER) ?? "/"} />;
  return (
    <main>
      <h1>Page not found</h1>
      <p>There is no page at this address.</p>
    </main>
  );
}
