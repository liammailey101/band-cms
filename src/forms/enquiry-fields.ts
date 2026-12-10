import { z } from "zod";
import { isEmailAddress } from "../fans/fan-sign-in";

/**
 * The questions an enquiry form asks, as Designers write them: one per line,
 * "Label | type | required", such as "Date of the gig | date | required" or
 * "Type of event | choice: Wedding, Festival, Private party". Type and
 * "required" may be left out (a short text answer, optional). Visitors'
 * email address is always asked for, first, so replies can go to them.
 */

export const ENQUIRY_FIELD_TYPES = ["text", "long text", "email", "phone", "date", "number", "choice"] as const;
export type EnquiryFieldType = (typeof ENQUIRY_FIELD_TYPES)[number];

export type EnquiryField = { label: string; type: EnquiryFieldType; required: boolean; options: string[] };

/** Questions one form may ask, besides the visitor's email. */
export const MAX_ENQUIRY_FIELDS = 15;
const MAX_LABEL = 200;
const MAX_OPTIONS = 30;

/** Longest answer each type takes. */
export const ANSWER_LIMITS: Record<EnquiryFieldType, number> = {
  text: 200,
  "long text": 5000,
  email: 320,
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
    const [label = "", kind = "text", flag = "", ...rest] = line.split("|").map((part) => part.trim());
    if (!label || label.length > MAX_LABEL || rest.length > 0) return null;
    if (flag !== "" && flag.toLowerCase() !== "required") return null;
    const field = typeOf(kind);
    if (!field) return null;
    fields.push({ label, required: flag !== "", ...field });
  }
  return fields;
}

function typeOf(kind: string): Pick<EnquiryField, "type" | "options"> | null {
  const lower = kind.toLowerCase();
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
export function answerProblem(field: EnquiryField, answer: string): "missing" | "too-long" | "not-valid" | null {
  if (answer === "") return field.required ? "missing" : null;
  if (answer.length > ANSWER_LIMITS[field.type]) return "too-long";
  switch (field.type) {
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(answer) && !Number.isNaN(Date.parse(`${answer}T00:00:00Z`)) ? null : "not-valid";
    case "number":
      return /^-?\d+(\.\d+)?$/.test(answer) ? null : "not-valid";
    case "email":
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
});
export type EnquiryFormSettings = z.infer<typeof enquiryFormSchema>;
