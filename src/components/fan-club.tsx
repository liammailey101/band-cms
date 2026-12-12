import { randomUUID } from "node:crypto";
import { z } from "zod";
import { FAN_NOTICES, type FanNotice } from "../fans/fan-sign-in";
import { defineComponent } from "./definition";
import { FocusOnLoad } from "./focus-on-load";

/**
 * The Fan club Component: visitors join the Artist's Fan club, or sign in to
 * it, by an emailed link. Signed in, it shows who they are and a Sign out
 * button. One Fan club covers every Site of the Artist (ADR 0002).
 */

const schema = z.object({
  heading: z.string().trim().max(200),
  intro: z.string().trim().max(1000),
  optInLabel: z.string().trim().min(1).max(200),
});
type FanClubProps = z.infer<typeof schema>;

type FanClubData = { fan: { email: string } | null; notice: FanNotice | null; returnPath: string };

const NOTICES: Record<FanNotice, string> = {
  sent: "Check your email: we've sent you a link to sign in. It works for one hour.",
  invalid: "Enter an email address, such as name@example.com.",
  "signed-in": "You're signed in to the fan club.",
  "signed-out": "You've signed out of the fan club.",
};

export function FanClub({ heading, intro, optInLabel, data }: FanClubProps & { data: FanClubData }) {
  const { fan, notice, returnPath } = data;
  // Rendered on the server only, so a fresh id keeps two forms on one Page apart.
  const id = `c-fan-club-${randomUUID().slice(0, 8)}`;
  const invalid = notice === "invalid" && !fan;
  return (
    <section className="c-fan-club" aria-labelledby={heading ? `${id}-heading` : undefined} aria-label={heading ? undefined : "Fan club"}>
      {heading ? (
        <h2 id={`${id}-heading`} className="c-fan-club__heading">
          {heading}
        </h2>
      ) : null}
      {notice && !invalid ? (
        <FocusOnLoad className="c-fan-club__notice">{NOTICES[notice]}</FocusOnLoad>
      ) : null}
      {fan ? (
        <form method="post" action="/_fans/sign-out" className="c-fan-club__signed-in">
          <p className="c-fan-club__who">
            Signed in as <strong>{fan.email}</strong>
          </p>
          <input type="hidden" name="returnPath" value={returnPath} />
          <button type="submit" className="bc-button c-fan-club__button">
            Sign out
          </button>
        </form>
      ) : (
        <form method="post" action="/_fans/sign-in" className="c-fan-club__form" noValidate>
          {intro ? <p className="c-fan-club__intro">{intro}</p> : null}
          <label htmlFor={`${id}-email`} className="c-fan-club__label">
            Email address
          </label>
          {invalid ? (
            <FocusOnLoad id={`${id}-error`} className="c-fan-club__error">
              {NOTICES.invalid}
            </FocusOnLoad>
          ) : null}
          <input
            id={`${id}-email`}
            className="c-fan-club__input"
            type="email"
            name="email"
            autoComplete="email"
            required
            maxLength={320}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-error` : undefined}
          />
          <div className="c-fan-club__opt-in">
            <input id={`${id}-opt-in`} type="checkbox" name="optIn" value="1" className="c-fan-club__checkbox" />
            <label htmlFor={`${id}-opt-in`}>{optInLabel}</label>
          </div>
          <input type="hidden" name="returnPath" value={returnPath} />
          <button type="submit" className="bc-button c-fan-club__button">
            Email me a sign-in link
          </button>
        </form>
      )}
    </section>
  );
}

export const fanClubComponent = defineComponent<FanClubProps, FanClubData>({
  type: "fan-club",
  // What a signed-in Fan sees.
  perVisitor: true,
  name: "Fan club",
  description: "Fans join the Artist's fan club, or sign in to it, by an emailed link, with an optional email sign-up. Works on every one of the Artist's Sites.",
  schema,
  defaults: { heading: "Join the fan club", intro: "", optInLabel: "Email me news and announcements" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "intro", label: "Introduction", kind: "textarea", hint: "Optional. Shown above the form, such as what Fans get." },
    { name: "optInLabel", label: "Email sign-up wording", kind: "text", hint: "The tick box Fans choose to get emails. It starts unticked." },
  ],
  async load(_props, context) {
    const asked = context.query.get("fan");
    const notice = (FAN_NOTICES as readonly string[]).includes(asked ?? "") ? (asked as FanNotice) : null;
    return { fan: context.fan ?? null, notice, returnPath: context.basePath };
  },
  classNames: [
    { selector: ".c-fan-club", description: "Fan club: the whole fan club box" },
    { selector: ".c-fan-club__heading", description: "Fan club: its heading" },
    { selector: ".c-fan-club__notice", description: "Fan club: a message after a form, such as “Check your email”" },
    { selector: ".c-fan-club__form", description: "Fan club: the join or sign-in form" },
    { selector: ".c-fan-club__intro", description: "Fan club: the introduction above the form" },
    { selector: ".c-fan-club__label", description: "Fan club: the email box's label" },
    { selector: ".c-fan-club__error", description: "Fan club: the message when the email address isn't right" },
    { selector: ".c-fan-club__input", description: "Fan club: the email box" },
    { selector: ".c-fan-club__opt-in", description: "Fan club: the email sign-up tick box and its wording" },
    { selector: ".c-fan-club__checkbox", description: "Fan club: the email sign-up tick box itself" },
    { selector: ".c-fan-club__button", description: "Fan club: the form's button (sign in, or sign out)" },
    { selector: ".c-fan-club__signed-in", description: "Fan club: what a signed-in Fan sees" },
    { selector: ".c-fan-club__who", description: "Fan club: who is signed in" },
  ],
  css: `.c-fan-club {
  max-width: 40rem;
  margin: var(--bc-space-4) auto;
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-fan-club__heading {
  margin-block-end: var(--bc-space-2);
}
.c-fan-club__notice {
  margin-block-end: var(--bc-space-2);
  font-weight: 700;
}
.c-fan-club__form,
.c-fan-club__signed-in {
  display: grid;
  gap: var(--bc-space-2);
  justify-items: start;
}
.c-fan-club__label {
  font-weight: 700;
}
.c-fan-club__error {
  font-weight: 700;
}
.c-fan-club__input {
  width: 100%;
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid currentColor;
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font: inherit;
}
.c-fan-club__opt-in {
  display: flex;
  align-items: center;
  gap: var(--bc-space-1);
}
.c-fan-club__checkbox {
  width: 24px;
  height: 24px;
}
.c-fan-club__button {
  min-height: 44px;
}`,
  render: FanClub,
});
