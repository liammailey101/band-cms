"use client";

import { ENQUIRY_FIELD_TYPES, MAX_ENQUIRY_FIELDS, parseEnquiryFields } from "@/forms/enquiry-questions";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { TextRowsEditor, type TextRows } from "./text-rows-editor";

/**
 * One question: its parts as Designers wrote them, "Label | type[: details] | required | when ...".
 * Anything the rows can't show (a flag other than "required", parts past the fourth) is kept in `other`
 * and written back as it was, so the check names it rather than the save dropping it.
 */
type Row = { label: string; type: string; details: string; required: boolean; when: string; other?: { flag: string; rest: string[] } };

function rowOf(line: string): Row {
  const [label = "", kind = "", flag = "", condition = "", ...rest] = line.split("|").map((part) => part.trim());
  const odd = (flag !== "" && flag.toLowerCase() !== "required") || rest.length > 0;
  const colon = kind.indexOf(":");
  const type = (colon === -1 ? kind : kind.slice(0, colon)).trim().toLowerCase() || "text";
  const details = colon === -1 ? "" : kind.slice(colon + 1).trim();
  const when = condition.replace(/^when\s+/i, "");
  return { label, type, details, required: flag.toLowerCase() === "required", when, ...(odd ? { other: { flag, rest } } : {}) };
}

function lineOf(row: Row) {
  if (!row.label.trim() && !row.details.trim() && !row.when.trim()) return "";
  const flag = row.other && !row.required ? row.other.flag : row.required ? "required" : "";
  const parts = [row.label.trim(), row.details.trim() ? `${row.type}: ${row.details.trim()}` : row.type, flag, row.when.trim() ? `when ${row.when.trim()}` : "", ...(row.other?.rest ?? [])];
  while (parts.at(-1) === "") parts.pop();
  return parts.join(" | ");
}

/** Why one question can't be used, given the ones before it (which can), in words. */
function problemOf(row: Row, earlier: Row[]): string {
  if (!row.label.trim()) return "Give it a label.";
  if (row.other) return "Use the fields above: a question has a label, a type, details, Required and Asked only when.";
  if (row.type === "reply email" && earlier.some((other) => other.type === "reply email")) return "Only one question can be the reply email.";
  if (row.type === "reply email" && row.when.trim()) return "The reply email is always asked, so it can't depend on an answer.";
  // Without its condition, is the question itself readable? If so, the condition is what's wrong.
  const alone = [...earlier, { ...row, when: "" }].map(lineOf).join("\n");
  if (parseEnquiryFields(alone) !== null) return "Asked only when must name an earlier choice question and some of its choices, as: Type of event is Wedding, Festival.";
  if (row.type === "choice") return "List at least two choices, separated by commas, up to 30.";
  if (row.type === "text" || row.type === "long text") return `Write its length as the fewest to the most characters, such as 20 to ${row.type === "text" ? 200 : 5000}, or leave Details empty.`;
  return "Check its label (up to 200 characters), type and details.";
}

export const QUESTION_ROWS: TextRows<Row> = {
  parse: (text) =>
    text
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map(rowOf),
  format: (rows) => rows.map(lineOf).filter(Boolean).join("\n"),
  check: (rows) => {
    const used = rows.flatMap((row, index) => (lineOf(row) ? [index] : []));
    if (used.length > MAX_ENQUIRY_FIELDS) return { row: used[MAX_ENQUIRY_FIELDS], message: `Keep to ${MAX_ENQUIRY_FIELDS} questions.` };
    // The first question that, added to those before it, can't be read is the one at fault.
    for (const [at, index] of used.entries()) {
      const lines = used.slice(0, at + 1).map((i) => lineOf(rows[i]));
      if (parseEnquiryFields(lines.join("\n")) === null) return { row: index, message: problemOf(rows[index], used.slice(0, at).map((i) => rows[i])) };
    }
    return null;
  },
  empty: () => ({ label: "", type: "text", details: "", required: false, when: "" }),
  nameOf: (row, index) => `Question ${index + 1}${row.label.trim() ? `: ${row.label.trim()}` : ""}`,
};

const TYPE_WORDS: Record<string, string> = {
  text: "Short text",
  "long text": "Long text",
  email: "Email address",
  "reply email": "Email to reply to",
  phone: "Phone number",
  date: "Date",
  number: "Number",
  choice: "Choice",
};

/** An enquiry form's questions as rows: label, type, details, Required, and when to ask it; in order. */
export function QuestionRows({ id, name, label, textHint, text, error }: { id: string; name: string; label: string; textHint?: string; text: string; error?: string | null }) {
  return (
    <TextRowsEditor
      id={id}
      name={name}
      label={label}
      textHint={<p>{textHint}</p>}
      text={text}
      error={error}
      rows={QUESTION_ROWS}
      addLabel="Add a question"
      max={MAX_ENQUIRY_FIELDS}
      movable
      hint={
        <p>
          {`Up to ${MAX_ENQUIRY_FIELDS}, in the order asked. The visitor's email address is asked first, unless a question of type Email to reply to asks for it where you put it. Details: for a choice, its choices separated by commas; for text, its fewest to most characters if you like, such as 20 to 5000. Asked only when: an earlier choice question and some of its choices, such as Type of event is Wedding, Festival.`}
        </p>
      }
      renderRow={({ row, index, id: rowId, firstId, invalid, describedBy, update }) => {
        const n = ` (question ${index + 1})`;
        const types = (ENQUIRY_FIELD_TYPES as readonly string[]).includes(row.type) ? ENQUIRY_FIELD_TYPES : [...ENQUIRY_FIELD_TYPES, row.type];
        return (
          <div className="grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)]">
            <div className="grid gap-1">
              <Label htmlFor={firstId}>
                <span>
                  Label
                  <span className="sr-only">{n}</span>
                </span>
              </Label>
              <Input id={firstId} value={row.label} maxLength={200} onChange={(event) => update({ label: event.target.value })} aria-invalid={invalid || undefined} aria-describedby={describedBy} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`${rowId}-type`}>
                <span>
                  Type
                  <span className="sr-only">{n}</span>
                </span>
              </Label>
              <NativeSelect id={`${rowId}-type`} value={row.type} onChange={(event) => update({ type: event.target.value })}>
                {types.map((type) => (
                  <NativeSelectOption key={type} value={type}>
                    {TYPE_WORDS[type] ?? type}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`${rowId}-details`}>
                <span>
                  Details
                  <span className="sr-only">{n}</span>
                </span>
              </Label>
              <Input
                id={`${rowId}-details`}
                value={row.details}
                placeholder={row.type === "choice" ? "Wedding, Festival, Private party" : row.type === "text" || row.type === "long text" ? "Optional, such as 20 to 5000" : ""}
                disabled={!["choice", "text", "long text"].includes(row.type) && !row.details}
                onChange={(event) => update({ details: event.target.value })}
              />
            </div>
            <div className="grid gap-1 sm:col-span-2 lg:col-span-2">
              <Label htmlFor={`${rowId}-when`}>
                <span>
                  Asked only when
                  <span className="sr-only">{n}</span>
                </span>
              </Label>
              <Input id={`${rowId}-when`} value={row.when} placeholder="Optional, such as Type of event is Wedding" onChange={(event) => update({ when: event.target.value })} />
            </div>
            <label className="flex items-center gap-2 self-end text-sm font-medium">
              <input type="checkbox" className="size-4 accent-primary" checked={row.required || row.type === "reply email"} disabled={row.type === "reply email"} onChange={(event) => update({ required: event.target.checked })} />
              <span>
                Required
                <span className="sr-only">{n}</span>
              </span>
            </label>
          </div>
        );
      }}
    />
  );
}
