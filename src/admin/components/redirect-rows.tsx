"use client";

import type { ReactNode } from "react";
import { MAX_REDIRECTS, MAX_REDIRECTS_LENGTH, parseRedirects } from "@/sites/redirects";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { TextRowsEditor, type TextRows } from "./text-rows-editor";

/** A redirect, or a note (a line starting with #) kept where it was. */
type Row = { from: string; to: string; note: string | null };

/** One line of the stored text as a row. A line without | keeps all its text as the old address, for the check to name. */
function rowOf(line: string): Row {
  if (line.startsWith("#")) return { from: "", to: "", note: line.slice(1).trim() };
  const bar = line.indexOf("|");
  return bar === -1 ? { from: line, to: "", note: null } : { from: line.slice(0, bar).trim(), to: line.slice(bar + 1).trim(), note: null };
}

const lineOf = (row: Row) => (row.note !== null ? (row.note.trim() ? `# ${row.note.trim()}` : "") : row.from.trim() || row.to.trim() ? `${row.from.trim()} | ${row.to.trim()}` : "");

export const REDIRECT_ROWS: TextRows<Row> = {
  parse: (text) =>
    text
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map(rowOf),
  format: (rows) => rows.map(lineOf).filter(Boolean).join("\n"),
  check: (rows) => {
    // Each row that isn't empty is one line, so the parser's line number names the row.
    const used = rows.flatMap((row, index) => (lineOf(row) ? [index] : []));
    const text = used.map((index) => lineOf(rows[index])).join("\n");
    // An old address starting with # would be saved as a note.
    const hashed = rows.findIndex((row) => row.note === null && row.from.trim().startsWith("#"));
    if (hashed !== -1) return { row: hashed, message: "The old address must start with /." };
    if (used.length > MAX_REDIRECTS) return { row: used[MAX_REDIRECTS], message: `Keep to ${MAX_REDIRECTS.toLocaleString("en-GB")} redirects.` };
    if (text.length > MAX_REDIRECTS_LENGTH) return { row: used.at(-1) ?? 0, message: `Keep all the redirects to ${MAX_REDIRECTS_LENGTH.toLocaleString("en-GB")} characters.` };
    const parsed = parseRedirects(text);
    return parsed.ok ? null : { row: used[parsed.line - 1] ?? 0, message: parsed.problem };
  },
  empty: () => ({ from: "", to: "", note: null }),
  nameOf: (row, index) => (row.note !== null ? `Note ${index + 1}` : `Redirect ${index + 1}`),
};

/** A Site's redirects as rows: old address and where it goes, with notes kept; "Paste many" adds lines as before. */
export function RedirectRows({ text, error, hint, textHint }: { text: string; error: string | null; hint: ReactNode; textHint: ReactNode }) {
  return (
    <TextRowsEditor
      id="redirects"
      name="redirects"
      label="Redirects"
      hint={hint}
      textHint={textHint}
      text={text}
      maxLength={MAX_REDIRECTS_LENGTH}
      error={error}
      rows={REDIRECT_ROWS}
      addLabel="Add a redirect"
      max={MAX_REDIRECTS}
      pasteMany={{ label: "Paste many", hint: "One a line: the old address, |, then where it goes. Lines starting with # are notes. They are added after the rows above." }}
      renderRow={({ row, index, id, firstId, invalid, describedBy, update }) =>
        row.note !== null ? (
          <div className="grid min-w-48 flex-1 gap-1">
            <Label htmlFor={firstId}>{`Note ${index + 1}`}</Label>
            <Input id={firstId} value={row.note} onChange={(event) => update({ note: event.target.value })} aria-invalid={invalid || undefined} aria-describedby={describedBy} />
          </div>
        ) : (
          <>
            <div className="grid min-w-40 flex-1 gap-1">
              <Label htmlFor={firstId}>
                <span>
                  Old address
                  <span className="sr-only">{` (redirect ${index + 1})`}</span>
                </span>
              </Label>
              <Input
                id={firstId}
                value={row.from}
                placeholder="/discography"
                spellCheck={false}
                className="font-mono text-sm"
                onChange={(event) => update({ from: event.target.value })}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
              />
            </div>
            <div className="grid min-w-40 flex-1 gap-1">
              <Label htmlFor={`${id}-to`}>
                <span>
                  Goes to
                  <span className="sr-only">{` (redirect ${index + 1})`}</span>
                </span>
              </Label>
              <Input
                id={`${id}-to`}
                value={row.to}
                placeholder="/music"
                spellCheck={false}
                className="font-mono text-sm"
                onChange={(event) => update({ to: event.target.value })}
                aria-invalid={invalid || undefined}
              />
            </div>
          </>
        )
      }
    />
  );
}
