import { adminOrigin } from "../admin/request-context";

/** Meta's fixed return address on the admin host (it must match the Meta app's settings exactly). */
export const metaRedirectUri = (headers: Headers) => `${adminOrigin(headers)}/_social/meta/callback`;

/** TikTok's fixed return address on the admin host (it must match the TikTok app's settings exactly). */
export const tiktokRedirectUri = (headers: Headers) => `${adminOrigin(headers)}/_social/tiktok/callback`;
