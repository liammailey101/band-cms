import { chromium, type Page } from "playwright";
import { baseUrl, platformDomain } from "./http";
import { adminHost } from "./outbox";

/** The admin's address, as a browser reaches it. */
export function adminOrigin() {
  return `${baseUrl.protocol}//${adminHost}${baseUrl.port ? `:${baseUrl.port}` : ""}`;
}

/** A Site's address, as a browser reaches it. */
export function siteOrigin(host: string) {
  return `${baseUrl.protocol}//${host}${baseUrl.port ? `:${baseUrl.port}` : ""}`;
}

/** Run `steps` in a browser page signed in with `cookie` (from signInAs). */
export async function inBrowser(cookie: string, steps: (page: Page) => Promise<void>) {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
  try {
    const context = await browser.newContext();
    const [name, value] = cookie.split("=");
    await context.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
    await steps(await context.newPage());
  } finally {
    await browser.close();
  }
}
