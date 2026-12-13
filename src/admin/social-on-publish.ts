import { getDb } from "../db/client";
import { parseSiteDateTime } from "../content/dates";
import {
  SOCIAL_NETWORKS_FIELD,
  SOCIAL_SEND_AT_FIELD,
  SOCIAL_SITE_FIELD,
  socialTextField,
  TIKTOK_BRANDED_FIELD,
  TIKTOK_COMMENT_FIELD,
  TIKTOK_DISCLOSE_FIELD,
  TIKTOK_DUET_FIELD,
  TIKTOK_PRIVACY_FIELD,
  TIKTOK_STITCH_FIELD,
  TIKTOK_YOUR_BRAND_FIELD,
} from "./social-fields";
import { devMailer } from "../email/dev-mailer";
import { log } from "../observability/log";
import type { PostableType } from "../social/compose";
import { sendSocialPost, type SendInput } from "../social/posts";
import { requestSocialPost } from "../social/requests";
import type { SocialNetwork, TikTokChoices } from "../db/schema";
import { field } from "./request-context";
import { socialPublisher } from "../social/publisher";
import { tiktokGateway } from "../social/tiktok";
import type { ItemActionInput } from "./content-routes";
import { WorkspaceError } from "./workspace-error";

/**
 * After Save and publish: send the Social post Staff ticked on the publish
 * screen, if any. The item is published whatever happens here; the screen
 * says how the post went (`?social=sent|scheduled|failed|not-live|bad-time|tiktok-choices|not-sent`), and
 * the social log has the detail.
 */
export async function postOnPublish(input: ItemActionInput, contentType: PostableType): Promise<string | void> {
  const networks = input.form.getAll(SOCIAL_NETWORKS_FIELD).map(String);
  if (networks.length === 0) return;
  const outcome = await send(input, contentType, networks);
  return `${input.itemPath}?published=1&social=${outcome}`;
}

async function send(input: ItemActionInput, contentType: PostableType, networks: string[]) {
  try {
    const result = await sendSocialPost(getDb(), input.signedIn.staff, input.artistId, socialPostInput(input.form, contentType, input.itemId, input.origin), socialDeps());
    return result.scheduled ? "scheduled" : result.failed.length ? "failed" : "sent";
  } catch (error) {
    if (error instanceof WorkspaceError) {
      if (error.code === "social-item-not-live") return "not-live";
      if (error.code === "social-send-at-invalid") return "bad-time";
      return TIKTOK_CHOICE_CODES.has(error.code) ? "tiktok-choices" : "not-sent";
    }
    log.error("social.post_on_publish_failed", { artistId: input.artistId, contentType, itemId: input.itemId, networks, error });
    return "not-sent";
  }
}

/** Refusals that mean the poster left a TikTok choice out, rather than TikTok being unavailable. */
const TIKTOK_CHOICE_CODES = new Set<string>(["social-tiktok-privacy-missing", "social-tiktok-branded-private", "social-tiktok-disclosure-missing"]);

/** The real network and mail senders. */
export const socialDeps = () => ({ publisher: socialPublisher(), mailer: devMailer(), tiktok: tiktokGateway() });

/** A Social post as the panel's fields (src/admin/components/social-post-fields.tsx) give it. */
export function socialPostInput(form: FormData, contentType: PostableType, itemId: string, adminOrigin: string): SendInput {
  const text = (network: SocialNetwork) => field(form, socialTextField(network));
  return {
    contentType,
    itemId,
    networks: form.getAll(SOCIAL_NETWORKS_FIELD).map(String),
    texts: { facebook: text("facebook"), instagram: text("instagram"), tiktok: text("tiktok") },
    siteId: field(form, SOCIAL_SITE_FIELD) || null,
    sendAt: sendAtFrom(field(form, SOCIAL_SEND_AT_FIELD)),
    adminOrigin,
    tiktok: form.getAll(SOCIAL_NETWORKS_FIELD).includes("tiktok") ? tiktokChoicesFrom(form) : null,
  };
}

/**
 * The TikTok choices as the panel gives them. Saying it is commercial
 * content means saying whose: the band's own, a paid partner's, or both.
 */
function tiktokChoicesFrom(form: FormData): TikTokChoices {
  const on = (name: string) => form.get(name) === "on";
  const disclose = on(TIKTOK_DISCLOSE_FIELD);
  const choices = {
    privacyLevel: field(form, TIKTOK_PRIVACY_FIELD),
    allowComment: on(TIKTOK_COMMENT_FIELD),
    allowDuet: on(TIKTOK_DUET_FIELD),
    allowStitch: on(TIKTOK_STITCH_FIELD),
    yourBrand: disclose && on(TIKTOK_YOUR_BRAND_FIELD),
    brandedContent: disclose && on(TIKTOK_BRANDED_FIELD),
  };
  if (disclose && !choices.yourBrand && !choices.brandedContent) throw new WorkspaceError("social-tiktok-disclosure-missing", TIKTOK_DISCLOSE_FIELD);
  return choices;
}

/** The time typed for a Social post: null for now, or a refusal for one that can't be read (or doesn't exist in UK time). */
function sendAtFrom(typed: string) {
  if (!typed.trim()) return null;
  const sendAt = parseSiteDateTime(typed);
  if (!sendAt) throw new WorkspaceError("social-send-at-invalid", SOCIAL_SEND_AT_FIELD);
  return sendAt;
}

/**
 * Just after Save and submit for approval: keep the Social post the
 * contributor set up with the Draft (src/social/requests.ts), or drop an
 * earlier one when nothing is ticked. A time that can't be read refuses it.
 */
export async function requestOnSubmit(input: ItemActionInput, contentType: PostableType) {
  const networks = input.form.getAll(SOCIAL_NETWORKS_FIELD).map(String);
  const chosen = networks.length ? socialPostInput(input.form, contentType, input.itemId, input.origin) : null;
  await requestSocialPost(getDb(), input.signedIn.staff, input.artistId, contentType, input.itemId, {
    networks,
    texts: chosen?.texts ?? {},
    siteId: chosen?.siteId ?? null,
    sendAt: chosen?.sendAt ?? null,
  });
}
