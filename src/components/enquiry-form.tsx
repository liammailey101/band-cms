import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import {
  ANSWER_LIMITS,
  answerName,
  enquiryFormSchema,
  parseEnquiryFields,
  type EnquiryField,
  type EnquiryFormSettings,
} from "../forms/enquiry-fields";
import { ENQUIRY_FORM_NAMES, ENQUIRY_FORM_TYPE, ENQUIRY_OUTCOMES, enquiryStartedToken, type EnquiryOutcome } from "../forms/enquiries";
import { LEGAL_PATHS } from "../sites/legal-documents";
import { defineComponent } from "./definition";
import { FocusOnLoad } from "./focus-on-load";
import { formReturnPath } from "./return-path";

/**
 * The Enquiry form Component: a contact, booking or "price me a gig" form
 * with the questions its Designer writes. Enquiries are emailed to the
 * address in its settings and kept in the admin (src/forms/enquiries.ts).
 * It shows nothing until that address is set, and sends only from the live
 * Site: a Draft preview shows the form without its button.
 */

/** Where the form posts. */
export const ENQUIRY_PATH = "/_enquiry";

/** Query values the answer comes back with. */
const OUTCOME_PARAM = "enquiry";
const FORM_PARAM = "form";

type Data = {
  questions: EnquiryField[];
  /** Null in a Draft preview, where the form can't be sent. */
  componentId: string | null;
  started: string;
  outcome: EnquiryOutcome | null;
  returnPath: string;
};

const MESSAGES: Record<Exclude<EnquiryOutcome, "sent">, string> = {
  invalid: "Some answers were missing or not in the right form, so your enquiry wasn't sent. Please fill the form in again.",
  limited: "You've sent several enquiries in the last few minutes. Please wait ten minutes, then try again.",
  expired: "This form was out of date, so your enquiry wasn't sent. Please fill it in again.",
};

function Question({ id, field, index }: { id: string; field: EnquiryField; index: number }) {
  const inputId = `${id}-${index}`;
  const name = answerName(index);
  const common = { id: inputId, name, required: field.required, className: "c-enquiry-form__input" };
  let control: ReactNode;
  switch (field.type) {
    case "long text":
      control = <textarea {...common} rows={6} maxLength={ANSWER_LIMITS[field.type]} />;
      break;
    case "choice":
      control = (
        <select {...common} defaultValue="">
          <option value="">Choose one</option>
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
      break;
    default: {
      const type = { text: "text", email: "email", phone: "tel", date: "date", number: "number" }[field.type];
      control = <input {...common} type={type} step={field.type === "number" ? "any" : undefined} maxLength={field.type === "date" || field.type === "number" ? undefined : ANSWER_LIMITS[field.type]} />;
    }
  }
  return (
    <div className="c-enquiry-form__field">
      <label htmlFor={inputId} className="c-enquiry-form__label">
        {field.label}
        {field.required ? null : <span className="c-enquiry-form__optional"> (optional)</span>}
      </label>
      {control}
    </div>
  );
}

export function EnquiryForm({ heading, intro, submitLabel, thanks, sendTo, data }: EnquiryFormSettings & { data: Data }) {
  if (!sendTo) return null;
  // Rendered on the server only, so a fresh id keeps two forms on one Page apart.
  const id = `c-enquiry-form-${randomUUID().slice(0, 8)}`;
  const { outcome } = data;
  return (
    <section className="c-enquiry-form" aria-labelledby={heading ? `${id}-heading` : undefined} aria-label={heading ? undefined : "Enquiry form"}>
      {heading ? (
        <h2 id={`${id}-heading`} className="c-enquiry-form__heading">
          {heading}
        </h2>
      ) : null}
      {outcome === "sent" ? (
        <FocusOnLoad className="c-enquiry-form__notice">{thanks}</FocusOnLoad>
      ) : (
        <>
          {outcome ? <FocusOnLoad className="c-enquiry-form__notice c-enquiry-form__notice--problem">{MESSAGES[outcome]}</FocusOnLoad> : null}
          <form method="post" action={ENQUIRY_PATH} className="c-enquiry-form__form">
            {intro ? <p className="c-enquiry-form__intro">{intro}</p> : null}
            <div className="c-enquiry-form__field">
              <label htmlFor={`${id}-email`} className="c-enquiry-form__label">
                Your email address
              </label>
              <input
                id={`${id}-email`}
                className="c-enquiry-form__input"
                type="email"
                name={ENQUIRY_FORM_NAMES.email}
                autoComplete="email"
                required
                maxLength={320}
              />
            </div>
            {data.questions.map((field, index) => (
              <Question key={index} id={id} field={field} index={index} />
            ))}
            {/* Left empty by people; bots that fill every box are turned away. */}
            <div className="bc-visually-hidden" aria-hidden="true">
              <label htmlFor={`${id}-leave-empty`}>Leave this empty</label>
              <input id={`${id}-leave-empty`} type="text" name={ENQUIRY_FORM_NAMES.leaveEmpty} tabIndex={-1} autoComplete="off" />
            </div>
            <p className="c-enquiry-form__privacy">
              We&apos;ll use what you send only to answer your enquiry. <a href={LEGAL_PATHS.privacy}>Privacy notice</a>
            </p>
            {data.componentId ? (
              <>
                <input type="hidden" name={ENQUIRY_FORM_NAMES.form} value={data.componentId} />
                <input type="hidden" name={ENQUIRY_FORM_NAMES.started} value={data.started} />
                <input type="hidden" name={ENQUIRY_FORM_NAMES.returnPath} value={data.returnPath} />
                <button type="submit" className="bc-button c-enquiry-form__button">
                  {submitLabel}
                </button>
              </>
            ) : (
              <p className="c-enquiry-form__preview-note">Preview: this form can be sent once the Page is published.</p>
            )}
          </form>
        </>
      )}
    </section>
  );
}

export const enquiryFormComponent = defineComponent<EnquiryFormSettings, Data>({
  type: ENQUIRY_FORM_TYPE,
  name: "Enquiry form",
  description:
    "A contact or booking form with your own questions. Enquiries are emailed to the address you give and kept under Enquiries in the admin. It shows nothing until that address is set.",
  schema: enquiryFormSchema,
  defaults: {
    heading: "Get in touch",
    intro: "",
    formName: "Contact",
    fields: "Your name | text | required\nMessage | long text | required",
    sendTo: "",
    submitLabel: "Send",
    thanks: "Thanks, your enquiry has been sent. We'll reply by email.",
  },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "intro", label: "Introduction", kind: "textarea", hint: "Optional. Shown above the questions." },
    { name: "formName", label: "Form name", kind: "text", hint: "Names this form in emails and in the admin, such as Booking enquiry." },
    {
      name: "fields",
      label: "Questions",
      kind: "textarea",
      hint: "One per line, as Label | type | required. Types: text, long text, email, phone, date, number, or choice: Option A, Option B. Leave out \"required\" to make it optional. Up to 15. The visitor's email address is always asked first.",
    },
    { name: "sendTo", label: "Send enquiries to", kind: "text", hint: "The email address enquiries go to, such as bookings@example.com. Replies go straight to the visitor." },
    { name: "submitLabel", label: "Button wording", kind: "text" },
    { name: "thanks", label: "Message after sending", kind: "textarea" },
  ],
  async load(props, context) {
    const asked = context.query.get(OUTCOME_PARAM);
    const known = (ENQUIRY_OUTCOMES as readonly string[]).includes(asked ?? "") ? (asked as EnquiryOutcome) : null;
    // An out-of-date form can't say which form it was, so every enquiry form on the Page says so.
    const outcome = known && (context.query.get(FORM_PARAM) === context.componentId || known === "expired") ? known : null;
    const componentId = context.isPreview ? null : (context.componentId ?? null);
    const questions = parseEnquiryFields(props.fields) ?? [];
    return {
      questions,
      componentId,
      started: componentId ? enquiryStartedToken(componentId, questions, context.now) : "",
      outcome,
      returnPath: formReturnPath(context, [OUTCOME_PARAM, FORM_PARAM]),
    };
  },
  classNames: [
    { selector: ".c-enquiry-form", description: "Enquiry form: the whole box" },
    { selector: ".c-enquiry-form__heading", description: "Enquiry form: its heading" },
    { selector: ".c-enquiry-form__notice", description: "Enquiry form: the message after sending" },
    { selector: ".c-enquiry-form__notice--problem", description: "Enquiry form: that message when it wasn't sent" },
    { selector: ".c-enquiry-form__form", description: "Enquiry form: the form" },
    { selector: ".c-enquiry-form__intro", description: "Enquiry form: the introduction above the questions" },
    { selector: ".c-enquiry-form__field", description: "Enquiry form: one question, its label and box" },
    { selector: ".c-enquiry-form__label", description: "Enquiry form: a question's label" },
    { selector: ".c-enquiry-form__optional", description: "Enquiry form: the \"(optional)\" after a label" },
    { selector: ".c-enquiry-form__input", description: "Enquiry form: an answer box, text area or list" },
    { selector: ".c-enquiry-form__privacy", description: "Enquiry form: the note on how answers are used" },
    { selector: ".c-enquiry-form__button", description: "Enquiry form: the send button" },
    { selector: ".c-enquiry-form__preview-note", description: "Enquiry form: the note in place of the button in a preview" },
  ],
  css: `.c-enquiry-form {
  max-width: 40rem;
  margin: var(--bc-space-4) auto;
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-enquiry-form__heading { margin-block-end: var(--bc-space-2); }
.c-enquiry-form__notice { font-weight: 700; }
.c-enquiry-form__notice--problem { margin-block-end: var(--bc-space-2); }
.c-enquiry-form__form {
  display: grid;
  gap: var(--bc-space-3);
}
.c-enquiry-form__field {
  display: grid;
  gap: var(--bc-space-1);
}
.c-enquiry-form__label { font-weight: 700; }
.c-enquiry-form__optional { font-weight: 400; }
.c-enquiry-form__input {
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid currentColor;
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font: inherit;
}
.c-enquiry-form__button {
  justify-self: start;
  min-height: 44px;
}
.c-enquiry-form__privacy,
.c-enquiry-form__preview-note {
  color: var(--bc-color-muted-text);
  font-size: 0.875rem;
}`,
  render: EnquiryForm,
});
