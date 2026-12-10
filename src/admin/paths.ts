/** Public path of an admin screen on the admin host, e.g. adminPath("midnight-mango", "/sign-in"). */
export function adminPath(workspaceSlug: string, subpath = "") {
  return `/${workspaceSlug}${subpath}`;
}

/**
 * A Site's free platform address, `<subdomain>.<platformDomain>`, on the same
 * scheme and port the admin is served on.
 */
export function siteAddress(adminOrigin: string, subdomain: string, platformDomain: string) {
  const url = new URL(adminOrigin);
  url.hostname = `${subdomain}.${platformDomain}`;
  return url.toString();
}
