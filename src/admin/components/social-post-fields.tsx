import { siteDateTimeValue } from "../../content/dates";
import type { SocialNetwork } from "../../db/schema";
import type { SocialPanel } from "../../social/posts";
import { NETWORK_NAMES } from "../../social/posts";
import { SOCIAL_NETWORKS_FIELD, SOCIAL_SEND_AT_FIELD, SOCIAL_SITE_FIELD, socialTextField } from "../social-fields";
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

export function SocialPostFields({ panel, idPrefix, intro, sendAtError, values = {} }: { panel: SocialPanel; idPrefix: string; intro?: string; sendAtError?: string | null; values?: Values }) {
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

/** What the item screen says about the Social post after Save and publish (`?social=`). */
export const SOCIAL_NOTICES: Record<string, string> = {
  sent: "Published, and posted to social media. The Artist's social log has links to the posts.",
  failed: "Published, but a social network refused the post. The Artist's social log says why, and we've emailed you.",
  scheduled: "Published. The Social post is scheduled: you can change or cancel it on the Artist's Social accounts screen until it goes.",
  "not-live": "Published. It wasn't posted to social media because it isn't live.",
  "bad-time": "Published, but nothing was posted to social media: the time to post couldn't be read. Use Post again to set it.",
  "not-sent": "Published, but it couldn't be posted to social media. Check the Artist's Social accounts screen.",
};
