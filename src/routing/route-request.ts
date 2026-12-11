/** The admin screens answer at this label of the platform domain. */
export const ADMIN_LABEL = "admin";

/**
 * Which part of the app serves a request. The admin host
 * (`admin.<PLATFORM_DOMAIN>`) goes to `app/admin`; every other host is a Site
 * and goes to `app/site`, so no Site path can ever reach an admin screen.
 */
export function internalPath(host: string, pathname: string, platformDomain: string) {
  return (isAdminHost(host, platformDomain) ? "/admin" : "/site") + pathname;
}

export function isAdminHost(host: string, platformDomain: string) {
  const hostname = host.toLowerCase().replace(/:\d+$/, "");
  return hostname === `${ADMIN_LABEL}.${platformDomain.toLowerCase()}`;
}

/** The path a visitor asked for, before the rewrite: admin layouts read it to mark where they are in the navigation, and a Site's Page not found to send the cookie banner back there. */
export const REQUESTED_PATH_HEADER = "x-bc-requested-path";
