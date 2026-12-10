import { randomUUID } from "node:crypto";
import { z } from "zod";
import { liveMailingList, SIGN_UP_OUTCOMES, type SignUpOutcome } from "../mailing/mailing-lists";
import { LEGAL_PATHS } from "../sites/legal-documents";
import { defineComponent, type ComponentContext } from "./definition";
import { FocusOnLoad } from "./focus-on-load";

/**
 * The Mailing list sign-up Component: visitors leave their email address
 * and it goes to the list the Artist's Staff connected, in Mailchimp or
 * Kit (src/mailing/mailing-lists.ts). It shows nothing until a list is
 * connected. After sending, a message says how it went and takes focus,
 * so screen readers read it out.
 */

/** Where the form posts. */
export const MAILING_LIST_PATH = "/_mailing-list";

const schema = z.object({
  heading: z.string().trim().max(200),
  intro: z.string().trim().max(1000),
  buttonLabel: z.string().trim().min(1).max(60),
});
type Props = z.infer<typeof schema>;
type Data = { connected: boolean; outcome: SignUpOutcome | null; returnPath: string };

const MESSAGES: Record<SignUpOutcome, string> = {
  sent: "Thanks for signing up. Check your inbox: you may need to confirm your address by email.",
  invalid: "Enter an email address, such as name@example.com.",
  refused: "Sorry, the mailing list wouldn't accept that address. Check it's right, then try again.",
  unsubscribed: "That address left this mailing list before, so it can't be added again here. To rejoin, use the sign-up link in one of our past emails, or contact us.",
  limited: "That address has been sent several sign-up emails already. Check your inbox, or try again in an hour.",
  unavailable: "Sorry, we couldn't sign you up just now. Please try again later.",
};

/** The page to come back to, as the visitor saw it (page number and filters), without an earlier outcome. */
function returnPathOf(context: ComponentContext) {
  const query = new URLSearchParams(context.query);
  query.delete("mailing");
  const page = context.pageNumber > 1 ? `${context.basePath === "/" ? "" : context.basePath}/page/${context.pageNumber}` : context.basePath;
  const rest = query.toString();
  return page + (rest ? `?${rest}` : "");
}

export function MailingListSignUp({ heading, intro, buttonLabel, data }: Props & { data: Data }) {
  if (!data.connected) return null;
  // Rendered on the server only, so a fresh id keeps two forms on one Page apart.
  const id = `c-mailing-list-${randomUUID().slice(0, 8)}`;
  const invalid = data.outcome === "invalid";
  return (
    <section className="c-mailing-list" aria-labelledby={heading ? `${id}-heading` : undefined} aria-label={heading ? undefined : "Mailing list"}>
      {heading ? (
        <h2 id={`${id}-heading`} className="c-mailing-list__heading">
          {heading}
        </h2>
      ) : null}
      {data.outcome && !invalid ? (
        <FocusOnLoad className={`c-mailing-list__notice${data.outcome === "sent" ? "" : " c-mailing-list__notice--problem"}`}>{MESSAGES[data.outcome]}</FocusOnLoad>
      ) : null}
      <form method="post" action={MAILING_LIST_PATH} className="c-mailing-list__form" noValidate>
        {intro ? <p className="c-mailing-list__intro">{intro}</p> : null}
        <label htmlFor={`${id}-email`} className="c-mailing-list__label">
          Email address
        </label>
        {invalid ? (
          <FocusOnLoad id={`${id}-error`} className="c-mailing-list__error">
            {MESSAGES.invalid}
          </FocusOnLoad>
        ) : null}
        <div className="c-mailing-list__row">
          <input
            id={`${id}-email`}
            className="c-mailing-list__input"
            type="email"
            name="email"
            autoComplete="email"
            required
            maxLength={320}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-error ${id}-privacy` : `${id}-privacy`}
          />
          <button type="submit" className="bc-button c-mailing-list__button">
            {buttonLabel}
          </button>
        </div>
        {/* Left empty by people; bots that fill every box are turned away. */}
        <div className="bc-visually-hidden" aria-hidden="true">
          <label htmlFor={`${id}-leave-empty`}>Leave this empty</label>
          <input id={`${id}-leave-empty`} type="text" name="bc_leave_empty" tabIndex={-1} autoComplete="off" />
        </div>
        <p id={`${id}-privacy`} className="c-mailing-list__privacy">
          We&apos;ll only use your address to send you news, and you can unsubscribe at any time. <a href={LEGAL_PATHS.privacy}>Privacy notice</a>
        </p>
        <input type="hidden" name="returnPath" value={data.returnPath} />
      </form>
    </section>
  );
}

export const mailingListComponent = defineComponent<Props, Data>({
  type: "mailing-list",
  name: "Mailing list sign-up",
  description: "Visitors sign up to the Artist's mailing list in Mailchimp or Kit. Connect the list under Fan club → Mailing list; it shows nothing until then.",
  schema,
  defaults: { heading: "Join the mailing list", intro: "", buttonLabel: "Sign up" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "intro", label: "Introduction", kind: "textarea", hint: "Optional. Shown above the form, such as what people get." },
    { name: "buttonLabel", label: "Button wording", kind: "text" },
  ],
  async load(_props, context) {
    const asked = context.query.get("mailing");
    const outcome = (SIGN_UP_OUTCOMES as readonly string[]).includes(asked ?? "") ? (asked as SignUpOutcome) : null;
    return { connected: (await liveMailingList(context.db, context.artistId)) !== null, outcome, returnPath: returnPathOf(context) };
  },
  classNames: [
    { selector: ".c-mailing-list", description: "Mailing list sign-up: the whole box" },
    { selector: ".c-mailing-list__heading", description: "Mailing list sign-up: its heading" },
    { selector: ".c-mailing-list__notice", description: "Mailing list sign-up: the message after signing up" },
    { selector: ".c-mailing-list__notice--problem", description: "Mailing list sign-up: that message when it didn't work" },
    { selector: ".c-mailing-list__form", description: "Mailing list sign-up: the form" },
    { selector: ".c-mailing-list__intro", description: "Mailing list sign-up: the introduction above the form" },
    { selector: ".c-mailing-list__label", description: "Mailing list sign-up: the email box's label" },
    { selector: ".c-mailing-list__error", description: "Mailing list sign-up: the message when the email address isn't right" },
    { selector: ".c-mailing-list__row", description: "Mailing list sign-up: the email box and button together" },
    { selector: ".c-mailing-list__input", description: "Mailing list sign-up: the email box" },
    { selector: ".c-mailing-list__button", description: "Mailing list sign-up: the button" },
    { selector: ".c-mailing-list__privacy", description: "Mailing list sign-up: the note on how the address is used" },
  ],
  css: `.c-mailing-list {
  max-width: 40rem;
  margin: var(--bc-space-4) auto;
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-mailing-list__heading { margin-block-end: var(--bc-space-2); }
.c-mailing-list__notice {
  margin-block-end: var(--bc-space-2);
  font-weight: 700;
}
.c-mailing-list__form {
  display: grid;
  gap: var(--bc-space-2);
}
.c-mailing-list__label,
.c-mailing-list__error { font-weight: 700; }
.c-mailing-list__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-2);
}
.c-mailing-list__input {
  flex: 1 1 16rem;
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid currentColor;
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font: inherit;
}
.c-mailing-list__button { min-height: 44px; }
.c-mailing-list__privacy {
  color: var(--bc-color-muted-text);
  font-size: 0.875rem;
}`,
  render: MailingListSignUp,
});
