import { randomUUID } from "node:crypto";
import { z } from "zod";
import { formatSiteDay, isoSiteDate } from "../content/dates";
import { artistNameOf } from "../content/artist-profile";
import { INVITE_OUTCOMES, type InviteOutcome } from "../fans/fan-invites";
import { presaleCodesForFans } from "../fans/presale-codes";
import { defineComponent } from "./definition";
import { FocusOnLoad } from "./focus-on-load";
import { linkTarget } from "./site-links";

/**
 * The Fan member area: a membership card, the Artist's presale codes and
 * a form to invite a friend. Each shows only to a signed-in Fan of the
 * Artist; signed-out visitors see a link to sign in instead, and the
 * member content is never loaded for them (it isn't in the page at all).
 */

const sitePage = (fallbackHint: string) =>
  z
    .string()
    .trim()
    .refine((text) => text.startsWith("/") && !text.startsWith("//") && linkTarget(text) !== null && !text.includes("#"), fallbackHint);

const SIGN_IN_PAGE_FIELD = {
  name: "signInPage",
  label: "Fan club Page",
  kind: "text",
  hint: "The address of the Page with the Fan club Component, such as /fan-club. Signed-out visitors are sent there to sign in.",
} as const;

/** What a signed-out visitor sees in place of member content. */
function SignInPrompt({ block, text, signInPage }: { block: string; text: string; signInPage: string }) {
  return (
    <p className={`${block}__sign-in`}>
      {text} <a href={signInPage}>Sign in or join the fan club</a>.
    </p>
  );
}

/** A member area box, with its heading named for assistive technology. */
function MemberBox({ className, heading, label, children }: { className: string; heading: string; label: string; children: React.ReactNode }) {
  const id = `${className}-${randomUUID().slice(0, 8)}`;
  return (
    <section className={className} aria-labelledby={heading ? id : undefined} aria-label={heading ? undefined : label}>
      {heading ? (
        <h2 id={id} className={`${className}__heading`}>
          {heading}
        </h2>
      ) : null}
      {children}
    </section>
  );
}

/** Each box's own frame and heading, under its own class names (Component CSS keeps to its own classes). */
function boxCss(block: string) {
  return `.${block} {
  max-width: 40rem;
  margin: var(--bc-space-4) auto;
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.${block}__heading {
  margin-block-end: var(--bc-space-2);
}`;
}

/** The class names every box has: itself, its heading and the sign-in link signed-out visitors see. */
function boxClasses(block: string, name: string) {
  return [
    { selector: `.${block}`, description: `${name}: the whole box` },
    { selector: `.${block}__heading`, description: `${name}: its heading` },
    { selector: `.${block}__sign-in`, description: `${name}: the sign-in link signed-out visitors see instead` },
  ];
}

/* ---------- Membership card ---------- */

const cardSchema = z.object({
  heading: z.string().trim().max(200),
  signInPage: sitePage("Use the address of the Fan club Page on this Site, such as /fan-club."),
});
type CardProps = z.infer<typeof cardSchema>;
type CardData = { card: { artistName: string; memberNumber: number; email: string; joined: string } | null };

export function MembershipCard({ heading, signInPage, data }: CardProps & { data: CardData }) {
  const { card } = data;
  return (
    <MemberBox className="c-membership-card" heading={heading} label="Membership card">
      {card ? (
        <div className="c-membership-card__card">
          <p className="c-membership-card__artist">{card.artistName} fan club</p>
          <p className="c-membership-card__number">
            <span className="c-membership-card__label">Member number</span> <strong>{card.memberNumber}</strong>
          </p>
          <p className="c-membership-card__email">{card.email}</p>
          <p className="c-membership-card__since">
            Joined <time dateTime={card.joined}>{formatSiteDay(card.joined)}</time>
          </p>
        </div>
      ) : (
        <SignInPrompt block="c-membership-card" text="Your membership card shows here once you're signed in." signInPage={signInPage} />
      )}
    </MemberBox>
  );
}

export const membershipCardComponent = defineComponent<CardProps, CardData>({
  type: "membership-card",
  // What a signed-in Fan sees.
  perVisitor: true,
  name: "Membership card",
  description: "A signed-in Fan's digital membership card, with their member number. Signed-out visitors see a link to sign in.",
  schema: cardSchema,
  defaults: { heading: "Your membership card", signInPage: "/fan-club" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional." }, SIGN_IN_PAGE_FIELD],
  async load(_props, context) {
    if (!context.fan) return { card: null };
    return {
      card: { artistName: await artistNameOf(context.db, context.artistId), memberNumber: context.fan.memberNumber, email: context.fan.email, joined: isoSiteDate(context.fan.joinedAt) },
    };
  },
  classNames: [
    ...boxClasses("c-membership-card", "Membership card"),
    { selector: ".c-membership-card__card", description: "Membership card: the card itself" },
    { selector: ".c-membership-card__artist", description: "Membership card: the fan club's name" },
    { selector: ".c-membership-card__number", description: "Membership card: the member number" },
    { selector: ".c-membership-card__label", description: "Membership card: the words “Member number”" },
    { selector: ".c-membership-card__email", description: "Membership card: the Fan's email address" },
    { selector: ".c-membership-card__since", description: "Membership card: when they joined" },
  ],
  css: `${boxCss("c-membership-card")}
.c-membership-card__card {
  display: grid;
  gap: var(--bc-space-1);
  max-width: 24rem;
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
  --bc-heading-ink: currentColor;
}
.c-membership-card__artist {
  font-family: var(--bc-font-heading);
  font-weight: var(--bc-heading-weight);
}
.c-membership-card__number strong {
  font-size: 2em;
  font-variant-numeric: tabular-nums;
}
.c-membership-card__label {
  display: block;
}`,
  render: MembershipCard,
});

/* ---------- Presale codes ---------- */

const codesSchema = cardSchema;
type CodesProps = z.infer<typeof codesSchema>;
type FanPresaleCode = { id: string; title: string; code: string; details: string; link: string | null; showUntil: string | null };
type CodesData = { codes: FanPresaleCode[] | null };

export function PresaleCodes({ heading, signInPage, data }: CodesProps & { data: CodesData }) {
  const { codes } = data;
  const Title = heading ? "h3" : "h2";
  return (
    <MemberBox className="c-presale-codes" heading={heading} label="Presale codes">
      {codes === null ? (
        <SignInPrompt block="c-presale-codes" text="Fans who join the fan club get presale codes for tickets here." signInPage={signInPage} />
      ) : codes.length === 0 ? (
        <p className="c-presale-codes__empty">No presale codes right now. Check back when new shows are announced.</p>
      ) : (
        <ul className="c-presale-codes__list">
          {codes.map((code) => (
            <li key={code.id} className="c-presale-codes__item">
              <Title className="c-presale-codes__title">{code.title}</Title>
              <p className="c-presale-codes__code">
                Code: <code>{code.code}</code>
              </p>
              {code.details ? <p className="c-presale-codes__details">{code.details}</p> : null}
              {code.showUntil ? (
                <p className="c-presale-codes__until">
                  Until <time dateTime={code.showUntil}>{formatSiteDay(code.showUntil)}</time>
                </p>
              ) : null}
              {code.link ? (
                <p>
                  <a className="bc-button c-presale-codes__link" href={code.link}>
                    Use this code<span className="bc-visually-hidden">: {code.title}</span>
                  </a>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </MemberBox>
  );
}

export const presaleCodesComponent = defineComponent<CodesProps, CodesData>({
  type: "presale-codes",
  // What a signed-in Fan sees.
  perVisitor: true,
  name: "Presale codes",
  description: "The Artist's presale codes, shown only to signed-in Fans. Signed-out visitors see a link to sign in.",
  schema: codesSchema,
  defaults: { heading: "Presale codes", signInPage: "/fan-club" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional." }, SIGN_IN_PAGE_FIELD],
  async load(_props, context) {
    if (!context.fan) return { codes: null };
    return { codes: await presaleCodesForFans(context.db, context.artistId, isoSiteDate(context.now)) };
  },
  classNames: [
    ...boxClasses("c-presale-codes", "Presale codes"),
    { selector: ".c-presale-codes__empty", description: "Presale codes: the message when there are none" },
    { selector: ".c-presale-codes__list", description: "Presale codes: the list of codes" },
    { selector: ".c-presale-codes__item", description: "Presale codes: one code" },
    { selector: ".c-presale-codes__title", description: "Presale codes: what a code is for" },
    { selector: ".c-presale-codes__code", description: "Presale codes: the code itself" },
    { selector: ".c-presale-codes__details", description: "Presale codes: a code's details" },
    { selector: ".c-presale-codes__until", description: "Presale codes: a code's last day" },
    { selector: ".c-presale-codes__link", description: "Presale codes: the button to use a code" },
  ],
  css: `${boxCss("c-presale-codes")}
.c-presale-codes__list {
  display: grid;
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-presale-codes__code code {
  font-size: 1.25em;
  font-weight: 700;
  letter-spacing: 0.05em;
}
.c-presale-codes__until {
  color: var(--bc-color-muted-text);
}
.c-presale-codes__link {
  min-height: 44px;
}`,
  render: PresaleCodes,
});

/* ---------- Invite a friend ---------- */

const inviteSchema = z.object({
  heading: z.string().trim().max(200),
  signInPage: sitePage("Use the address of the Fan club Page on this Site, such as /fan-club."),
});
type InviteProps = z.infer<typeof inviteSchema>;

type InviteNotice = InviteOutcome;
type InviteData = { signedIn: boolean; notice: InviteNotice | null; returnPath: string };

const INVITE_MESSAGES: Record<InviteNotice, string> = {
  sent: "Invitation sent. Your friend gets an email with a link to join.",
  invalid: "Enter your friend's email address, such as name@example.com.",
  limit: "You've sent a lot of invitations today. Try again tomorrow.",

};

export function FanInvite({ heading, signInPage, data }: InviteProps & { data: InviteData }) {
  const id = `c-fan-invite-${randomUUID().slice(0, 8)}`;
  const invalid = data.notice === "invalid";
  return (
    <MemberBox className="c-fan-invite" heading={heading} label="Invite a friend">
      {!data.signedIn ? (
        <SignInPrompt block="c-fan-invite" text="Fans in the fan club can invite friends to join." signInPage={signInPage} />
      ) : (
        <form method="post" action="/_fans/invite" className="c-fan-invite__form" noValidate>
          {data.notice && !invalid ? <FocusOnLoad className="c-fan-invite__notice">{INVITE_MESSAGES[data.notice]}</FocusOnLoad> : null}
          <label htmlFor={`${id}-email`} className="c-fan-invite__label">
            Your friend&apos;s email address
          </label>
          {invalid ? (
            <FocusOnLoad id={`${id}-error`} className="c-fan-invite__error">
              {INVITE_MESSAGES.invalid}
            </FocusOnLoad>
          ) : null}
          <input
            id={`${id}-email`}
            className="c-fan-invite__input"
            type="email"
            name="email"
            autoComplete="off"
            required
            maxLength={320}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-error` : undefined}
          />
          <input type="hidden" name="returnPath" value={data.returnPath} />
          <input type="hidden" name="invitePage" value={signInPage} />
          <button type="submit" className="bc-button c-fan-invite__button">
            Send invitation
          </button>
        </form>
      )}
    </MemberBox>
  );
}

export const fanInviteComponent = defineComponent<InviteProps, InviteData>({
  type: "fan-invite",
  // What a signed-in Fan sees.
  perVisitor: true,
  name: "Invite a friend",
  description: "Signed-in Fans invite a friend by email to join the fan club. Signed-out visitors see a link to sign in.",
  schema: inviteSchema,
  defaults: { heading: "Invite a friend", signInPage: "/fan-club" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { ...SIGN_IN_PAGE_FIELD, hint: `${SIGN_IN_PAGE_FIELD.hint} The invitation email links there too.` },
  ],
  async load(_props, context) {
    const asked = context.query.get("invite");
    const notice = (INVITE_OUTCOMES as readonly string[]).includes(asked ?? "") ? (asked as InviteNotice) : null;
    return { signedIn: Boolean(context.fan), notice: context.fan ? notice : null, returnPath: context.basePath };
  },
  classNames: [
    ...boxClasses("c-fan-invite", "Invite a friend"),
    { selector: ".c-fan-invite__form", description: "Invite a friend: the form" },
    { selector: ".c-fan-invite__notice", description: "Invite a friend: the message after sending" },
    { selector: ".c-fan-invite__label", description: "Invite a friend: the email box's label" },
    { selector: ".c-fan-invite__error", description: "Invite a friend: the message when the address isn't right" },
    { selector: ".c-fan-invite__input", description: "Invite a friend: the email box" },
    { selector: ".c-fan-invite__button", description: "Invite a friend: the Send invitation button" },
  ],
  css: `${boxCss("c-fan-invite")}
.c-fan-invite__form {
  display: grid;
  gap: var(--bc-space-2);
  justify-items: start;
}
.c-fan-invite__label,
.c-fan-invite__notice,
.c-fan-invite__error {
  font-weight: 700;
}
.c-fan-invite__input {
  width: 100%;
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid currentColor;
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font: inherit;
}
.c-fan-invite__button {
  min-height: 44px;
}`,
  render: FanInvite,
});
