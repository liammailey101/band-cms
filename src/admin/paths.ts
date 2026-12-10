/** Public path of an admin screen on the admin host, e.g. adminPath("midnight-mango", "/sign-in"). */
export function adminPath(workspaceSlug: string, subpath = "") {
  return `/${workspaceSlug}${subpath}`;
}

/**
 * A Site's free platform address, built from the admin's own origin
 * ("https://admin.bandcms.com" → "https://undertones.bandcms.com/") so it
 * keeps the scheme and port the admin is served on.
 */
export function siteAddress(adminOrigin: string, subdomain: string) {
  const url = new URL(adminOrigin);
  url.hostname = url.hostname.replace(/^admin\./, `${subdomain}.`);
  return url.toString();
}
