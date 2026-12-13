import { siteDateTimeValue } from "../../content/dates";
import type { SocialNetwork } from "../../db/schema";
import type { SocialPanel, TikTokPanel } from "../../social/posts";
import { PRIVACY_NAMES } from "../../social/tiktok";
import { NETWORK_NAMES } from "../../social/posts";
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
} from "../social-fields";
import { Label } from "../ui/label";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { Textarea } from "../ui/textarea";
import { FIELD_GROUP } from "./field";
import { WhenInput } from "./when-input";

/** The id of the first network that can be ticked, for an error about the networks. */
export function firstNetworkId(panel: SocialPanel, idPrefix: string) {
  const first = panel.accounts.find((a) => a.blocked === null) ?? panel.accounts[0];
  return first ? `${idPrefix}-${SOCIAL_NETWORKS_FIELD}-${first.network}` : undefined;
}

/**
 * The Social post part of a Content item's publish form (CONTEXT.md: Social
 * post): which of the Artist's networks to post to when Save and publish is
 * pressed, the text for each, and which of the Artist's Sites to link to.
 * Save draft ignores it.
 */
type Values = { texts?: Partial<Record<SocialNetwork, string>>; siteId?: string | null; sendAt?: Date | null };
/** Messages for TikTok's choices, by field (TIKTOK_PRIVACY_FIELD, TIKTOK_DISCLOSE_FIELD). */
type TikTokErrors = Partial<Record<string, string>>;

export function SocialPostFields({
  panel,
  idPrefix,
  intro,
  sendAtError,
  tiktokErrors = {},
  values = {},
}: {
  panel: SocialPanel;
  idPrefix: string;
  intro?: string;
  sendAtError?: string | null;
  tiktokErrors?: TikTokErrors;
  values?: Values;
}) {
  // Ids are `<idPrefix>-<field name>`, so the error summary links to them (src/admin/components/form-checks.tsx).
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <fieldset className="grid gap-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-semibold">Social post</legend>
      <p className="text-sm text-muted-foreground">
        {intro ?? "Posted when you press Save and publish, or when the item goes live if that is later."} Leave a text empty to post the item&apos;s title and summary. Instagram posts end &ldquo;Link in bio&rdquo;, as links in captions can&apos;t be clicked.
      </p>
      {panel.accounts.map((account) => (
        <div key={account.network} className="grid gap-2">
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id={id(`${SOCIAL_NETWORKS_FIELD}-${account.network}`)}
              name={SOCIAL_NETWORKS_FIELD}
              value={account.network}
              defaultChecked={account.ticked}
              disabled={account.blocked !== null}
              aria-describedby={account.blocked ? id(`${SOCIAL_NETWORKS_FIELD}-${account.network}-blocked`) : undefined}
              className="size-4 accent-primary"
            />
            <Label htmlFor={id(`${SOCIAL_NETWORKS_FIELD}-${account.network}`)}>{`Post to ${NETWORK_NAMES[account.network]} (${account.name})`}</Label>
          </div>
          {account.blocked ? (
            <p id={id(`${SOCIAL_NETWORKS_FIELD}-${account.network}-blocked`)} className="text-sm text-muted-foreground">
              {account.blocked}
            </p>
          ) : (
            <div className={FIELD_GROUP}>
              <Label htmlFor={id(socialTextField(account.network))}>{`Text for ${NETWORK_NAMES[account.network]}`}</Label>
              <p id={id(`${socialTextField(account.network)}-hint`)} className="text-sm text-muted-foreground">
                {`Up to ${account.limit.toLocaleString("en-GB")} characters.`}
              </p>
              <Textarea
                id={id(socialTextField(account.network))}
                name={socialTextField(account.network)}
                rows={3}
                maxLength={account.limit}
                defaultValue={values.texts?.[account.network] ?? ""}
                aria-describedby={id(`${socialTextField(account.network)}-hint`)}
              />
              {account.network === "tiktok" && panel.tiktok ? <TikTokChoicesFields tiktok={panel.tiktok} id={id} errors={tiktokErrors} /> : null}
            </div>
          )}
        </div>
      ))}
      {panel.sites.length > 1 ? (
        <div className={FIELD_GROUP}>
          <Label htmlFor={id(SOCIAL_SITE_FIELD)}>Link to the item on</Label>
          <NativeSelect id={id(SOCIAL_SITE_FIELD)} name={SOCIAL_SITE_FIELD} defaultValue={values.siteId ?? panel.mainSiteId ?? ""}>
            {panel.sites.map((site) => (
              <NativeSelectOption key={site.id} value={site.id}>
                {site.id === panel.mainSiteId ? `${site.name} (Main Site)` : site.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      ) : null}
      <div data-invalid={sendAtError ? "" : undefined} className={FIELD_GROUP}>
        <Label htmlFor={id(SOCIAL_SEND_AT_FIELD)}>Date and time to post (UK time)</Label>
        <p id={id(`${SOCIAL_SEND_AT_FIELD}-hint`)} className="text-sm text-muted-foreground">
          Leave empty to post straight away. A time to come schedules the post; you can change or cancel it until then.
        </p>
        {sendAtError ? (
          <p id={id(`${SOCIAL_SEND_AT_FIELD}-error`)} className="text-sm font-medium text-destructive">
            {sendAtError}
          </p>
        ) : null}
        <WhenInput
          id={id(SOCIAL_SEND_AT_FIELD)}
          name={SOCIAL_SEND_AT_FIELD}
          type="datetime-local"
          defaultValue={values.sendAt ? siteDateTimeValue(values.sendAt) : ""}
          aria-describedby={sendAtError ? `${id(`${SOCIAL_SEND_AT_FIELD}-error`)} ${id(`${SOCIAL_SEND_AT_FIELD}-hint`)}` : id(`${SOCIAL_SEND_AT_FIELD}-hint`)}
          aria-invalid={sendAtError ? true : undefined}
        />
      </div>
    </fieldset>
  );
}

/**
 * The choices TikTok's rules make the poster take for each post: who can
 * see it (no default), which interactions to allow (none by default, and
 * never one the account has switched off), and whether it is commercial
 * content, with TikTok's own wording for the labels and the agreement.
 */
function TikTokChoicesFields({ tiktok, id, errors }: { tiktok: TikTokPanel; id: (name: string) => string; errors: TikTokErrors }) {
  const { creator, video } = tiktok;
  const describedBy = (name: string, hint: boolean) => [errors[name] ? id(`${name}-error`) : null, hint ? id(`${name}-hint`) : null].filter(Boolean).join(" ") || undefined;
  const errorFor = (name: string) =>
    errors[name] ? (
      <p id={id(`${name}-error`)} className="text-sm font-medium text-destructive">
        {errors[name]}
      </p>
    ) : null;
  const check = (name: string, label: string, disabled = false, hint?: string) => (
    <div data-invalid={errors[name] ? "" : undefined} className="grid gap-1 data-[invalid]:border-l-4 data-[invalid]:border-destructive data-[invalid]:pl-3">
      {errorFor(name)}
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          id={id(name)}
          name={name}
          disabled={disabled}
          aria-describedby={describedBy(name, Boolean(hint))}
          aria-invalid={errors[name] ? true : undefined}
          className="mt-0.5 size-4 accent-primary"
        />
        <div className="grid gap-0.5">
          <Label htmlFor={id(name)}>{label}</Label>
          {hint ? (
            <p id={id(`${name}-hint`)} className="text-sm text-muted-foreground">
              {hint}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
  const offInApp = "Turned off for this account in the TikTok app.";
  return (
    <div className="grid gap-4 rounded-md border p-3">
      <p className="text-sm">{`Posts to TikTok as ${creator.nickname} (@${creator.username}), ${video ? "with the item's uploaded video" : "with the item's image as a photo post"}. TikTok takes a few minutes to process a post before it shows on the profile.`}</p>
      <div data-invalid={errors[TIKTOK_PRIVACY_FIELD] ? "" : undefined} className={FIELD_GROUP}>
        <Label htmlFor={id(TIKTOK_PRIVACY_FIELD)}>Who can see the TikTok post</Label>
        {errorFor(TIKTOK_PRIVACY_FIELD)}
        <NativeSelect
          id={id(TIKTOK_PRIVACY_FIELD)}
          name={TIKTOK_PRIVACY_FIELD}
          defaultValue=""
          aria-describedby={describedBy(TIKTOK_PRIVACY_FIELD, false)}
          aria-invalid={errors[TIKTOK_PRIVACY_FIELD] ? true : undefined}
        >
          <NativeSelectOption value="" disabled>
            Choose who can see it
          </NativeSelectOption>
          {creator.privacyLevels.map((level) => (
            <NativeSelectOption key={level} value={level}>
              {PRIVACY_NAMES[level] ?? level}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Allow people to</legend>
        {check(TIKTOK_COMMENT_FIELD, "Comment", creator.commentDisabled, creator.commentDisabled ? offInApp : undefined)}
        {video ? check(TIKTOK_DUET_FIELD, "Duet", creator.duetDisabled, creator.duetDisabled ? offInApp : undefined) : null}
        {video ? check(TIKTOK_STITCH_FIELD, "Stitch", creator.stitchDisabled, creator.stitchDisabled ? offInApp : undefined) : null}
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Commercial content</legend>
        {check(TIKTOK_DISCLOSE_FIELD, "This post promotes a brand, product or service", false, "You need to indicate if your content promotes yourself, a third party, or both.")}
        <div className="grid gap-2 ps-6">
          {check(TIKTOK_YOUR_BRAND_FIELD, "Your brand", false, "It promotes the band itself. It will be labelled \u2018Promotional content\u2019.")}
          {check(TIKTOK_BRANDED_FIELD, "Branded content", false, "It promotes someone else, as a paid partnership. It will be labelled \u2018Paid partnership\u2019. Branded content visibility cannot be set to private.")}
        </div>
      </fieldset>
      <p className="text-sm">
        By posting, you agree to TikTok&apos;s{" "}
        <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" className="underline underline-offset-4">
          Music Usage Confirmation
        </a>
        , and for branded content its{" "}
        <a href="https://www.tiktok.com/legal/page/global/bc-policy/en" className="underline underline-offset-4">
          Branded Content Policy
        </a>
        .
      </p>
    </div>
  );
}

/** What the item screen says about the Social post after Save and publish (`?social=`). */
export const SOCIAL_NOTICES: Record<string, string> = {
  sent: "Published, and posted to social media. The Artist's social log has links to the posts.",
  failed: "Published, but a social network refused the post. The Artist's social log says why, and we've emailed you.",
  scheduled: "Published. The Social post is scheduled: you can change or cancel it on the Artist's Social accounts screen until it goes.",
  "not-live": "Published. It wasn't posted to social media because it isn't live.",
  "bad-time": "Published, but nothing was posted to social media: the time to post couldn't be read. Use Post again to set it.",
  "not-sent": "Published, but it couldn't be posted to social media. Check the Artist's Social accounts screen.",
  "tiktok-choices": "Published, but nothing was posted to social media: TikTok needs you to choose who can see the post (and, for commercial content, whose). Use Post again to post it.",
};
