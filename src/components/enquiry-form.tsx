import { randomUUID } from "node:crypto";
import { Fragment, type ReactNode } from "react";
import {
  ANSWER_LIMITS,
  answerName,
  enquiryFormSchema,
  parseEnquiryFields,
  parseHints,
  replyEmailIndex,
  takesEnquiries,
  type EnquiryField,
  type EnquiryFormSettings,
} from "../forms/enquiry-fields";
import { ENQUIRY_FORM_NAMES, ENQUIRY_FORM_TYPE, ENQUIRY_OUTCOMES, enquiryStartedToken, type EnquiryOutcome } from "../forms/enquiries";
import { EnquiryFormEnhancer } from "./enquiry-form-enhancer";
import { inlineRuns } from "./rich-text-links";
import { defineComponent } from "./definition";
import { FocusOnLoad } from "./focus-on-load";
import { formReturnPath } from "./return-path";

/**
 * The Enquiry form Component: a contact, booking or "price me a gig" form
 * with the questions its Designer writes. Enquiries are kept in the admin
 * and emailed to the address in its settings, when there is one
 * (src/forms/enquiries.ts). It sends only from the live Site: a Draft
 * preview shows the form without its button. With JavaScript, questions
 * asked only for some choices hide until then, a choice's hint shows under
 * it, and long answers count down near their limit
 * (src/components/enquiry-form-enhancer.tsx).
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

type QuestionProps = { id: string; field: EnquiryField; index: number; hints: Map<string, string>; choosePrompt: string };

/** "Only for Bookings or Press.": said in words, for when JavaScript can't hide the question. */
function onlyFor(answers: string[]) {
  return `Only for ${answers.length === 1 ? answers[0] : `${answers.slice(0, -1).join(", ")} or ${answers.at(-1)}`}.`;
}

function Question({ id, field, index, hints, choosePrompt }: QuestionProps) {
  const inputId = `${id}-${index}`;
  const name = answerName(index);
  const hint = hints.get(field.label);
  // A choice's options with hints: the chosen one's shows under the list.
  const optionHints = field.type === "choice" ? Object.fromEntries(field.options.flatMap((option) => (hints.has(option) ? [[option, hints.get(option)!]] : []))) : {};
  const hasOptionHints = Object.keys(optionHints).length > 0;
  const describedBy = [hint ? `${inputId}-hint` : "", hasOptionHints ? `${inputId}-choice-hint` : ""].filter(Boolean).join(" ") || undefined;
  // A question asked only for some choices is not required in the HTML, so the form
  // still sends without JavaScript; the enhancer requires it once it shows.
  const common = { id: inputId, name, required: field.required && !field.when, className: "c-enquiry-form__input", "aria-describedby": describedBy };
  let control: ReactNode;
  switch (field.type) {
    case "long text":
      control = <textarea {...common} rows={6} minLength={field.minLength} maxLength={field.maxLength ?? ANSWER_LIMITS[field.type]} />;
      break;
    case "choice":
      control = (
        <select {...common} defaultValue="" data-hints={hasOptionHints ? JSON.stringify(optionHints) : undefined}>
          <option value="">{choosePrompt}</option>
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
      break;
    case "reply email":
      control = <input {...common} type="email" autoComplete="email" maxLength={ANSWER_LIMITS[field.type]} />;
      break;
    default: {
      const type = { text: "text", email: "email", phone: "tel", date: "date", number: "number" }[field.type];
      control = <input {...common} type={type} step={field.type === "number" ? "any" : undefined} maxLength={field.type === "date" || field.type === "number" ? undefined : ANSWER_LIMITS[field.type]} />;
    }
  }
  return (
    <div
      className="c-enquiry-form__field"
      data-when={field.when ? field.when.question : undefined}
      data-when-answers={field.when ? JSON.stringify(field.when.answers) : undefined}
      data-required={field.when && field.required ? "" : undefined}
    >
      <label htmlFor={inputId} className="c-enquiry-form__label">
        {field.label}
        {field.required ? null : <span className="c-enquiry-form__optional"> (optional)</span>}
      </label>
      {field.when ? <p className="c-enquiry-form__when">{onlyFor(field.when.answers)}</p> : null}
      {hint ? (
        <p id={`${inputId}-hint`} className="c-enquiry-form__hint">
          {hint}
        </p>
      ) : null}
      {control}
      {hasOptionHints ? <p id={`${inputId}-choice-hint`} className="c-enquiry-form__hint c-enquiry-form__choice-hint" /> : null}
    </div>
  );
}

/** Words with [linked words](address) as links. */
function LinkedText({ text }: { text: string }) {
  return inlineRuns(text).map((run, i) => (run.href ? <a key={i} href={run.href}>{run.text}</a> : <Fragment key={i}>{run.text}</Fragment>));
}

export function EnquiryForm({ heading, intro, sendTo, inboxOnly, submitLabel, thanks, choosePrompt, hints, privacyText, data }: EnquiryFormSettings & { data: Data }) {
  // With nowhere to send or keep enquiries, the form would only lose them.
  if (!takesEnquiries({ sendTo, inboxOnly })) return null;
  // Rendered on the server only, so a fresh id keeps two forms on one Page apart.
  const id = `c-enquiry-form-${randomUUID().slice(0, 8)}`;
  const { outcome, questions } = data;
  const hintsByName = parseHints(hints) ?? new Map<string, string>();
  const asksForEmail = replyEmailIndex(questions) !== -1;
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
          <EnquiryFormEnhancer>
            <form method="post" action={ENQUIRY_PATH} className="c-enquiry-form__form">
              {intro ? <p className="c-enquiry-form__intro">{intro}</p> : null}
              {asksForEmail ? null : (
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
              )}
              {questions.map((field, index) => (
                <Question key={index} id={id} field={field} index={index} hints={hintsByName} choosePrompt={choosePrompt} />
              ))}
              {/* Left empty by people; bots that fill every box are turned away. */}
              <div className="bc-visually-hidden" aria-hidden="true">
                <label htmlFor={`${id}-leave-empty`}>Leave this empty</label>
                <input id={`${id}-leave-empty`} type="text" name={ENQUIRY_FORM_NAMES.leaveEmpty} tabIndex={-1} autoComplete="off" />
              </div>
              <p className="c-enquiry-form__privacy">
                <LinkedText text={privacyText} />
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
          </EnquiryFormEnhancer>
        </>
      )}
    </section>
  );
}

export const enquiryFormComponent = defineComponent<EnquiryFormSettings, Data>({
  type: ENQUIRY_FORM_TYPE,
  // Each view signs the time the form was shown (src/forms/enquiries.ts).
  perVisitor: true,
  name: "Enquiry form",
  description:
    "A contact or booking form with your own questions. Enquiries are kept under Enquiries in the admin, and emailed to the address you give (or kept there only, if you choose).",
  schema: enquiryFormSchema,
  defaults: {
    heading: "Get in touch",
    intro: "",
    formName: "Contact",
    fields: "Your name | text | required\nMessage | long text | required",
    sendTo: "",
    submitLabel: "Send",
    thanks: "Thanks, your enquiry has been sent. We'll reply by email.",
    choosePrompt: "Choose one",
    hints: "",
    privacyText: "We'll use what you send only to answer your enquiry. [Privacy notice](/privacy)",
    inboxOnly: false,
  },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "intro", label: "Introduction", kind: "textarea", hint: "Optional. Shown above the questions." },
    { name: "formName", label: "Form name", kind: "text", hint: "Names this form in emails and in the admin, such as Booking enquiry." },
    {
      name: "fields",
      label: "Questions",
      kind: "textarea",
      rows: "enquiry-questions",
      hint: "One per line, as Label | type | required. Types: text, long text (or long text: 20 to 5000, for its fewest and most characters), email, phone, date, number, or choice: Option A, Option B. Leave out \"required\" to make it optional. Add | when Question is Option A, Option B to ask it only for those answers to an earlier choice. Up to 15. The visitor's email address is asked first, unless a question of type reply email asks for it where you put it.",
    },
    { name: "hints", label: "Hints", kind: "textarea", hint: "Optional. One per line, as Question | hint (shown under that question) or Option | hint (shown under its choice list once that option is chosen)." },
    { name: "choosePrompt", label: "Choice list prompt", kind: "text", hint: "The first, empty entry of each choice list, such as Choose one." },
    { name: "privacyText", label: "Privacy note", kind: "textarea", hint: "Under the questions. [Words](/privacy) makes a link." },
    { name: "sendTo", label: "Send enquiries to", kind: "text", hint: "Optional: the email address enquiries go to, such as bookings@example.com; replies go straight to the visitor. With none, the form shows only when it keeps enquiries in the admin (below)." },
    { name: "inboxOnly", label: "Keep enquiries in the admin only", kind: "checkbox", hint: "With no address above, show the form anyway and keep what is sent under Enquiries, without emailing it." },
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
    { selector: ".c-enquiry-form__hint", description: "Enquiry form: a hint under a question" },
    { selector: ".c-enquiry-form__choice-hint", description: "Enquiry form: the hint for the option chosen in a list" },
    { selector: ".c-enquiry-form__when", description: "Enquiry form: which choices a question is for (hidden with JavaScript, which hides the question instead)" },
    { selector: ".c-enquiry-form__count", description: "Enquiry form: how many characters a long answer has, near its limit" },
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
.c-enquiry-form__field[hidden] { display: none; }
.c-enquiry-form__label { font-weight: 700; }
.c-enquiry-form__optional { font-weight: 400; }
.c-enquiry-form__hint,
.c-enquiry-form__when,
.c-enquiry-form__count {
  margin: 0;
  color: var(--bc-color-muted-text);
  font-size: 0.875rem;
}
.c-enquiry-form__choice-hint:empty { display: none; }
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
