/**
 * A social network (Meta or TikTok) refused or failed: `auth` means the
 * token or code is no good (Staff must connect again), `unavailable` that
 * it may work later, `refused` that it won't take this request.
 */
export class SocialNetworkError extends Error {
  constructor(
    readonly reason: "auth" | "unavailable" | "refused",
    message: string,
  ) {
    super(message);
  }
}
