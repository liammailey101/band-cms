import type { SocialNetwork } from "../db/schema";

/** The publish form's Social post fields (src/admin/components/social-post-fields.tsx). */
export const SOCIAL_NETWORKS_FIELD = "socialNetworks";
export const socialTextField = (network: SocialNetwork) => `socialText-${network}`;
export const SOCIAL_SITE_FIELD = "socialSite";
export const SOCIAL_SEND_AT_FIELD = "socialSendAt";
