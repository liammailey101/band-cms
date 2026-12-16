/** The domain every free platform address hangs off, e.g. "bandcms.com". */
export function platformDomain() {
  return process.env.PLATFORM_DOMAIN ?? "bandcms.localhost";
}

/**
 * The Platform admin's address when no request says it, for emails sent from
 * background work: https://platform.<domain>, or http with the dev port locally.
 */
export function platformOriginFromEnv() {
  const domain = platformDomain();
  return domain.endsWith(".localhost") ? `http://platform.${domain}:${process.env.PORT ?? 3000}` : `https://platform.${domain}`;
}
