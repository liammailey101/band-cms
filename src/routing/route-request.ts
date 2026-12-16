/** The Workspaces' admin screens answer at this label of the platform domain. */
export const ADMIN_LABEL = "admin";
/** The Platform admin (ADR 0012) answers at this label of the platform domain. */
export const PLATFORM_LABEL = "platform";

/**
 * Which part of the app serves a request. The admin host
 * (`admin.<PLATFORM_DOMAIN>`) goes to `app/admin`, the Platform admin's host
 * (`platform.<PLATFORM_DOMAIN>`) to `app/platform`; every other host is a
 * Site and goes to `app/site`, so no Site path can ever reach an admin screen,
 * and neither admin can reach the other's.
 */
export function internalPath(host: string, pathname: string, platformDomain: string) {
  const label = hostLabel(host, platformDomain);
  return (label === ADMIN_LABEL ? "/admin" : label === PLATFORM_LABEL ? "/platform" : "/site") + pathname;
}

/** New Site wizard previews (#295) answer at this label of the platform domain: a Site host with no Site, so they can't reach a real Site's cookies. */
export const PREVIEW_LABEL = "preview";

export function isPreviewHost(host: string, platformDomain: string) {
  return host.toLowerCase().replace(/:\d+$/, "") === `${PREVIEW_LABEL}.${platformDomain.toLowerCase()}`;
}

export function isAdminHost(host: string, platformDomain: string) {
  return hostLabel(host, platformDomain) === ADMIN_LABEL;
}

export function isPlatformHost(host: string, platformDomain: string) {
  return hostLabel(host, platformDomain) === PLATFORM_LABEL;
}

/** "admin" or "platform" for those hosts of the platform domain, ignoring port and case; null for any other. */
function hostLabel(host: string, platformDomain: string) {
  const hostname = host.toLowerCase().replace(/:\d+$/, "");
  for (const label of [ADMIN_LABEL, PLATFORM_LABEL]) {
    if (hostname === `${label}.${platformDomain.toLowerCase()}`) return label;
  }
  return null;
}

/** The path a visitor asked for, before the rewrite: admin layouts read it to mark where they are in the navigation, and a Site's Page not found to send the cookie banner back there. */
export const REQUESTED_PATH_HEADER = "x-bc-requested-path";
