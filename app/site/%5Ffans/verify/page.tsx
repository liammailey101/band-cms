import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { resolveSiteByHost } from "@/sites/resolve-site";
import { hashedStylesheet, siteStylesheetHref } from "@/sites/site-stylesheet";
import { fontCssOrigin } from "@/themes/fonts";
import { loadSiteTheme } from "@/themes/themes";
import { fontStylesheetUrl } from "@/themes/tokens";

type Props = { searchParams: Promise<{ token?: string; failed?: string }> };

/**
 * "same-origin": the link's token never goes to another site in a referrer,
 * while the Sign in post still carries this Site's Origin (see the staff
 * verify page). Kept out of search engines.
 */
export const metadata: Metadata = { title: "Sign in to the fan club", referrer: "same-origin", robots: { index: false, follow: false } };

/**
 * Where a Fan's emailed link lands, in the Site's own look. Signing in takes
 * a button press, so email scanners that open links in advance cannot use up
 * the single-use link.
 */
export default async function FanVerifyPage({ searchParams }: Props) {
  const { token = "", failed } = await searchParams;
  const db = getDb();
  const site = await resolveSiteByHost(db, (await headers()).get("host") ?? "", platformDomain());
  if (!site) notFound();
  const theme = await loadSiteTheme(db, site.id);
  const fonts = fontStylesheetUrl(theme.tokens, fontCssOrigin(), theme.customCss);
  return (
    <>
      {fonts ? <link rel="stylesheet" href={fonts} precedence="default" /> : null}
      <link rel="stylesheet" href={siteStylesheetHref(hashedStylesheet(theme).hash)} precedence="default" />
      <main id="main" className="c-fan-club">
        <h1 className="c-fan-club__heading">{site.artistName} fan club</h1>
        {failed ? (
          <>
            <p className="c-fan-club__notice">That sign-in link has expired or was already used.</p>
            <p>
              <a href="/">Go back to the site</a> and ask for a new link.
            </p>
          </>
        ) : (
          <form method="post" action="/_fans/confirm" className="c-fan-club__form">
            <p>Press the button to sign in to the {site.artistName} fan club on this site.</p>
            <input type="hidden" name="token" value={token} />
            <button type="submit" className="bc-button c-fan-club__button">
              Sign in
            </button>
          </form>
        )}
      </main>
    </>
  );
}
