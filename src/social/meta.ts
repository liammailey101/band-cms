/**
 * What Band CMS needs from Meta's Graph API to connect an Artist's Facebook
 * Page and Instagram professional account (Facebook Login for Business), so
 * the rest of the app and its tests never call Meta directly. `metaGateway()`
 * is the real one, or null until META_APP_ID and META_APP_SECRET are set.
 * Tokens never reach logs.
 */

export const GRAPH_VERSION = "v26.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** What Band CMS asks the band to allow: list their Pages, post to a Page, post to Instagram. */
export const META_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic", "instagram_content_publish", "business_management"];

/** A Facebook Page the signed-in Facebook user manages, with its Instagram account if one is linked. */
export type MetaPage = { id: string; name: string; accessToken: string; instagram: { id: string; username: string } | null };

export type MetaGateway = {
  /** Where to send Staff to sign in to Facebook and allow Band CMS. */
  authorizeUrl(input: { state: string; redirectUri: string }): string;
  /** The Pages (with their own tokens) the Facebook user who came back with this code manages. */
  pagesFor(input: { code: string; redirectUri: string }): Promise<MetaPage[]>;
};

/** Meta refused or failed: `auth` means the token or code is no good (Staff must connect again). */
export class MetaError extends Error {
  constructor(
    readonly reason: "auth" | "unavailable" | "refused",
    message: string,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

/** Read Meta's answer, turning its error shape into a MetaError (code 190 is an expired or revoked token). */
export async function graph<T>(fetcher: Fetch, url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch (error) {
    throw new MetaError("unavailable", error instanceof Error ? error.message : "network error");
  }
  const body = (await response.json().catch(() => ({}))) as { error?: { code?: number; message?: string } } & T;
  if (response.ok && !body.error) return body;
  const code = body.error?.code;
  const reason = code === 190 || code === 102 || response.status === 401 ? "auth" : response.status >= 500 ? "unavailable" : "refused";
  throw new MetaError(reason, `Meta ${response.status} ${code ?? ""}: ${body.error?.message ?? "no message"}`.trim());
}

export function makeMetaGateway(appId: string, appSecret: string, fetcher: Fetch = fetch): MetaGateway {
  return {
    authorizeUrl({ state, redirectUri }) {
      const query = new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, state, response_type: "code", scope: META_SCOPES.join(",") });
      return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${query}`;
    },
    async pagesFor({ code, redirectUri }) {
      const short = await graph<{ access_token: string }>(
        fetcher,
        `${GRAPH}/oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code })}`,
      );
      // A long-lived user token gives Page tokens that don't expire by time.
      const long = await graph<{ access_token: string }>(
        fetcher,
        `${GRAPH}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: short.access_token })}`,
      );
      const pages = await graph<{ data: { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }[] }>(
        fetcher,
        `${GRAPH}/me/accounts?${new URLSearchParams({ fields: "id,name,access_token,instagram_business_account{id,username}", limit: "100", access_token: long.access_token })}`,
      );
      return pages.data.map((page) => ({
        id: page.id,
        name: page.name,
        accessToken: page.access_token,
        instagram: page.instagram_business_account ? { id: page.instagram_business_account.id, username: page.instagram_business_account.username ?? page.instagram_business_account.id } : null,
      }));
    },
  };
}

/** The real gateway, or null when Meta isn't set up (META_APP_ID, META_APP_SECRET). */
export function metaGateway(): MetaGateway | null {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  return appId && appSecret ? makeMetaGateway(appId, appSecret) : null;
}
