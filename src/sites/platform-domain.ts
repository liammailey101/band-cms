/** The domain every free platform address hangs off, e.g. "bandcms.com". */
export function platformDomain() {
  return process.env.PLATFORM_DOMAIN ?? "bandcms.localhost";
}
