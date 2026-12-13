import type { SocialNetwork } from "../db/schema";

/** The publish form's Social post fields (src/admin/components/social-post-fields.tsx). */
export const SOCIAL_NETWORKS_FIELD = "socialNetworks";
export const socialTextField = (network: SocialNetwork) => `socialText-${network}`;
export const SOCIAL_SITE_FIELD = "socialSite";
export const SOCIAL_SEND_AT_FIELD = "socialSendAt";
/** TikTok's own choices (src/social/tiktok.ts), only when TikTok is offered. */
export const TIKTOK_PRIVACY_FIELD = "tiktokPrivacy";
export const TIKTOK_COMMENT_FIELD = "tiktokComment";
export const TIKTOK_DUET_FIELD = "tiktokDuet";
export const TIKTOK_STITCH_FIELD = "tiktokStitch";
export const TIKTOK_DISCLOSE_FIELD = "tiktokDisclose";
export const TIKTOK_YOUR_BRAND_FIELD = "tiktokYourBrand";
export const TIKTOK_BRANDED_FIELD = "tiktokBranded";
