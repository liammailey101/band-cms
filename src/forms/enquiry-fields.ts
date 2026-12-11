import { z } from "zod";
import { refusedHrefs } from "../components/rich-text-links";
import { isEmailAddress } from "../fans/fan-sign-in";

/**
 * The questions an enquiry form asks, as Designers write them: one per line,
 * "Label | type | required", such as "Date of the gig | date | required" or
 * "Type of event | choice: Wedding, Festival, Private party". Type and
 * "required" may be left out (a short text answer, optional).
 *
 * A fourth part asks a question only for some answers to an earlier choice:
 * "Venue | text | required | when Type of event is Wedding, Festival". A long
 * answer can say how long it must be: "Message | long text: 20 to 5000"
 * (or "Name | text: 2 to 100").
 * Visitors' email address is always asked for, so replies can go to them:
 * first, unless a "reply email" question puts it elsewhere ("Your email |
 * reply email"), always required.
 */

export const ENQUIRY_FIELD_TYPES = ["text", "long text", "email", "reply email", "phone", "date", "number", "choice"] as const;
export type EnquiryFieldType = (typeof ENQUIRY_FIELD_TYPES)[number];

/** Asked only when the earlier choice question at `question` (its place in the list) has one of `answers`. */
export type AskedWhen = { question: number; answers: string[] };

export type EnquiryField = {
  label: string;
  type: EnquiryFieldType;
  required: boolean;
  options: string[];
  when?: AskedWhen;
  /** Text and long text: the fewest and most characters, when the Designer sets them. */
  minLength?: number;
  maxLength?: number;
};

/** Questions one form may ask, besides the visitor's email. */
export const MAX_ENQUIRY_FIELDS = 15;
const MAX_LABEL = 200;
const MAX_OPTIONS = 30;

/** Longest answer each type takes. */
export const ANSWER_LIMITS: Record<EnquiryFieldType, number> = {
  text: 200,
  "long text": 5000,
  email: 320,
  "reply email": 320,
  phone: 40,
  date: 10,
  number: 20,
  choice: 200,
};

/** The form name each answer is posted under: its place in the list. */
export const answerName = (index: number) => `answer-${index}`;

/** The questions, or null when a line doesn't follow the format (the settings form then refuses it). */
export function parseEnquiryFields(text: string): EnquiryField[] | null {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > MAX_ENQUIRY_FIELDS) return null;
  const fields: EnquiryField[] = [];
  for (const line of lines) {
    const [label = "", kind = "text", flag = "", condition = "", ...rest] = line.split("|").map((part) => part.trim());
    if (!label || label.length > MAX_LABEL || rest.length > 0) return null;
    if (flag !== "" && flag.toLowerCase() !== "required") return null;
    const field = typeOf(kind);
    if (!field) return null;
    const when = condition ? askedWhen(condition, fields) : undefined;
    // The visitor's email is always needed, so it is always asked.
    if (when === null || (when && field.type === "reply email")) return null;
    // The visitor's email is always needed, for the reply.
    const required = flag !== "" || field.type === "reply email";
    fields.push({ label, required, ...field, ...(when ? { when } : {}) });
  }
  if (fields.filter((field) => field.type === "reply email").length > 1) return null;
  return fields;
}

/** "when <earlier choice question> is <some of its options>", or null when it names no such question or options. */
function askedWhen(condition: string, earlier: EnquiryField[]): AskedWhen | null {
  const match = /^when\s+(.+?)\s+is\s+(.+)$/is.exec(condition);
  if (!match) return null;
  const question = earlier.findIndex((field) => field.type === "choice" && field.label.toLowerCase() === match[1].trim().toLowerCase());
  if (question === -1) return null;
  const answers = match[2]
    .split(",")
    .map((answer) => answer.trim())
    .filter(Boolean);
  const options = earlier[question].options;
  if (answers.length === 0 || answers.some((answer) => !options.includes(answer))) return null;
  return { question, answers };
}

/**
 * Which questions are asked, given the answers posted (by place in the list):
 * each is, unless it depends on a choice that wasn't given one of its
 * answers. A choice that itself wasn't asked counts as unanswered, so
 * answers can't be slipped in down a chain of conditions.
 */
export function askedQuestions(fields: EnquiryField[], answers: string[]): boolean[] {
  const asked: boolean[] = [];
  fields.forEach((field, index) => {
    const when = field.when;
    asked[index] = !when || (asked[when.question] && when.answers.includes(answers[when.question] ?? ""));
  });
  return asked;
}

/** The visitor's email answer is the one replies go to: where the form asks for it. */
export function replyEmailIndex(fields: EnquiryField[]) {
  return fields.findIndex((field) => field.type === "reply email");
}

function typeOf(kind: string): Pick<EnquiryField, "type" | "options" | "minLength" | "maxLength"> | null {
  const lower = kind.toLowerCase();
  // "text: 2 to 100", "long text: 20 to 5000": the fewest and most characters.
  const lengths = /^(text|long text)\s*:\s*(\d+)\s+to\s+(\d+)$/i.exec(kind);
  if (lengths) {
    const type = lengths[1].toLowerCase() as "text" | "long text";
    const [minLength, maxLength] = [Number(lengths[2]), Number(lengths[3])];
    if (minLength > maxLength || maxLength > ANSWER_LIMITS[type]) return null;
    return { type, options: [], minLength, maxLength };
  }
  if (lower.startsWith("choice")) {
    const match = /^choice\s*:(.*)$/is.exec(kind);
    const options = (match?.[1] ?? "")
      .split(",")
      .map((option) => option.trim())
      .filter(Boolean);
    if (options.length < 2 || options.length > MAX_OPTIONS || options.some((option) => option.length > ANSWER_LIMITS.choice)) return null;
    return { type: "choice", options: [...new Set(options)] };
  }
  const type = ENQUIRY_FIELD_TYPES.find((candidate) => candidate === lower && candidate !== "choice");
  return type ? { type, options: [] } : null;
}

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
