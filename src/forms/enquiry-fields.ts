import { z } from "zod";
import { refusedHrefs } from "../components/rich-text-links";
import { isEmailAddress } from "../fans/fan-sign-in";
import { ANSWER_LIMITS, parseEnquiryFields, type EnquiryField } from "./enquiry-questions";

// The questions themselves, read from what Designers write, live in their own module so the admin's row editor can use them in the browser.
export * from "./enquiry-questions";

/** Why an answer can't be taken, or null if it can. Browsers check most of this before sending. */
export function answerProblem(field: EnquiryField, answer: string): "missing" | "too-short" | "too-long" | "not-valid" | null {
  if (answer === "") return field.required ? "missing" : null;
  if (answer.length > (field.maxLength ?? ANSWER_LIMITS[field.type])) return "too-long";
  if (field.minLength && answer.length < field.minLength) return "too-short";
  switch (field.type) {
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(answer) && !Number.isNaN(Date.parse(`${answer}T00:00:00Z`)) ? null : "not-valid";
    case "number":
      return /^-?\d+(\.\d+)?$/.test(answer) ? null : "not-valid";
    case "email":
    case "reply email":
      return isEmailAddress(answer) ? null : "not-valid";
    case "choice":
      return field.options.includes(answer) ? null : "not-valid";
    default:
      return null;
  }
}

/** An enquiry form Component's settings (src/components/enquiry-form.tsx), here so the route that takes its enquiries reads them the same way. */
export const enquiryFormSchema = z.object({
  heading: z.string().trim().max(200),
  intro: z.string().trim().max(1000),
  formName: z.string().trim().min(1).max(100),
  fields: z
    .string()
    .trim()
    .max(5000)
    .refine((text) => parseEnquiryFields(text) !== null, "One question per line, as Label | type | required."),
  sendTo: z
    .string()
    .trim()
    .max(320)
    .refine((text) => text === "" || isEmailAddress(text), "An email address, such as bookings@example.com."),
  submitLabel: z.string().trim().min(1).max(60),
  thanks: z.string().trim().min(1).max(500),
  /** With no address to send to, keep enquiries in the admin only; without this, the form waits for an address. */
  inboxOnly: z.boolean().default(false),
  /** The empty first entry of each choice list. */
  choosePrompt: z.string().trim().min(1).max(60).default("Choose one"),
  /** "Question or option | hint", one a line: under a question, or under a choice list once that option is chosen. */
  hints: z
    .string()
    .trim()
    .max(5000)
    .default("")
    .refine((text) => parseHints(text) !== null, "One hint per line, as Question or option | hint."),
  /** Under the questions; [words](/privacy) makes a link. */
  privacyText: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .default("We'll use what you send only to answer your enquiry. [Privacy notice](/privacy)")
    .refine((text) => refusedHrefs(text).length === 0, "Links must be to a page on this Site, http(s) or mailto."),
});

/** The hints, by the question label or option they belong to; null when a line isn't "name | hint". */
export function parseHints(text: string): Map<string, string> | null {
  const hints = new Map<string, string>();
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const at = line.indexOf("|");
    const name = line.slice(0, at).trim();
    const hint = line.slice(at + 1).trim();
    if (at === -1 || !name || !hint || hint.length > 300) return null;
    hints.set(name, hint);
  }
  return hints;
}
export type EnquiryFormSettings = z.infer<typeof enquiryFormSchema>;

/** Whether a form takes enquiries: it has an address to email them to, or is set to keep them in the admin only. */
export function takesEnquiries(settings: Pick<EnquiryFormSettings, "sendTo" | "inboxOnly">) {
  return settings.sendTo !== "" || settings.inboxOnly;
}
