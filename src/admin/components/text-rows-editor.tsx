"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { useHydrated } from "./use-hydrated";
import { useReorderableRows } from "./use-reorderable-rows";

/** A row's problem: its place in the list, from 0, and what is wrong, in words. */
export type RowProblem = { row: number; message: string };

/** What one kind of row list needs: reading the stored text into rows and writing them back, and checking them. */
export type TextRows<Row> = {
  /** The stored text as rows (one a line). */
  parse: (text: string) => Row[];
  /** The rows as stored text, empty rows left out. */
  format: (rows: Row[]) => string;
  /** The first row that can't be used, or null when all can. */
  check: (rows: Row[]) => RowProblem | null;
  empty: () => Row;
  /** "Redirect 3", "Question 2: Date of the gig": how a row is read out. */
  nameOf: (row: Row, index: number) => string;
};

type Keyed<Row> = Row & { key: number };

/** What `renderRow` gets: the row, its place and name, ids, and how to change it. */
export type RowView<Row> = {
  row: Row;
  index: number;
  name: string;
  /** The row's own id prefix: its controls are `${id}-<part>`. */
  id: string;
  /** The id of the row's first control: the error summary and the row's problem focus it. */
  firstId: string;
  invalid: boolean;
  /** Ids to add to the first control's aria-describedby: the row's problem, when it has one. */
  describedBy: string | undefined;
  update: (change: Partial<Row>) => void;
};

type Props<Row> = {
  /** The field's id: the first row's first control takes it (the row at fault, when the server sent a problem back), so the error summary can link to it. */
  id: string;
  /** The form field the rows are sent as: the same text the box held, so stored data is unchanged. */
  name: string;
  label: string;
  hint?: ReactNode;
  /** The hint for the plain text box shown without JavaScript: how to write the lines. */
  textHint: ReactNode;
  text: string;
  maxLength?: number;
  /** A problem the server sent back, shown above the rows. */
  error?: string | null;
  rows: TextRows<Row>;
  renderRow: (view: RowView<Row>) => ReactNode;
  addLabel: string;
  /** At most this many rows; Add stops there. */
  max?: number;
  /** Rows have Move up and Move down (the order matters). */
  movable?: boolean;
  /** A "Paste many" disclosure for adding many rows at once, written as the stored text. */
  pasteMany?: { label: string; hint: string };
};

/**
 * A setting stored as text, one item a line in a small syntax (redirects as
 * "/old | /new", enquiry questions as "Label | type | required"), edited as
 * rows: a field for each part, Add and Remove, and Move up and Move down
 * where order matters. The rows are written back into the same text, so what
 * is stored doesn't change. Before sending, the rows are checked: the first
 * row that can't be used is named, marked and focused. Without JavaScript
 * the plain text box shows instead, as before.
 */
export function TextRowsEditor<Row>({ id, name, label, hint, textHint, text, maxLength, error, rows: kind, renderRow, addLabel, max, movable, pasteMany }: Props<Row>) {
  const hydrated = useHydrated();
  const errorId = `${id}-error`;
  if (!hydrated) {
    return (
      <div className="grid gap-2">
        <Label htmlFor={id}>{label}</Label>
        <div id={`${id}-hint`} className="grid gap-1 text-sm text-muted-foreground">
          {textHint}
        </div>
        {error ? (
          <p id={errorId} className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <Textarea
          id={id}
          name={name}
          rows={12}
          maxLength={maxLength}
          spellCheck={false}
          className="font-mono text-sm"
          defaultValue={text}
          aria-describedby={error ? `${errorId} ${id}-hint` : `${id}-hint`}
          aria-invalid={error ? true : undefined}
        />
      </div>
    );
  }
  return <Rows {...{ id, name, label, hint, text, error, kind, renderRow, addLabel, max, movable, pasteMany }} />;
}

function Rows<Row>({
  id,
  name,
  label,
  hint,
  text,
  error,
  kind,
  renderRow,
  addLabel,
  max,
  movable,
  pasteMany,
}: Omit<Props<Row>, "rows" | "maxLength" | "textHint"> & { kind: TextRows<Row> }) {
  const nextKey = useRef(0);
  const keyed = (row: Row): Keyed<Row> => ({ ...row, key: nextKey.current++ });
  // Moves and removals read a row out by its place before the change.
  const current = useRef<Keyed<Row>[]>([]);
  const { rows, setRows, announcement, setAnnouncement, remove, listRef, fallbackRef, moveButton } = useReorderableRows<Keyed<Row>>(
    () => {
      const parsed = kind.parse(text);
      return (parsed.length ? parsed : [kind.empty()]).map(keyed);
    },
    (row: Keyed<Row>): string => kind.nameOf(row, current.current.indexOf(row)),
  );
  useEffect(() => {
    current.current = rows;
  });
  const [problem, setProblem] = useState<RowProblem | null>(null);
  // A problem the server sent back is marked at the row the check finds at fault (the first row when it
  // finds none, as for a problem only the server sees). That row's first control takes the field's id,
  // so the error summary's link lands on it.
  const [sentBack, setSentBack] = useState<number | null>(() => (error ? Math.min(kind.check(rows)?.row ?? 0, rows.length - 1) : null));
  const anchor = useRef(sentBack ?? 0).current;
  const [pasted, setPasted] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  // Until a row is changed, the stored text goes back as it was, so opening the screen changes nothing
  // (rewriting it would tidy spacing and count as an unsaved change).
  const [edited, setEdited] = useState(false);
  const value = edited ? kind.format(rows) : text;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = `${id}-error`;
  const rowId = (row: Keyed<Row>) => `${id}-row-${row.key}`;
  const firstId = (row: Keyed<Row>, index: number) => (index === anchor ? id : `${rowId(row)}-first`);
  const full = max !== undefined && rows.length >= max;

  // Autosave and the leave warning watch the form's fields: say the text changed.
  useEffect(() => {
    if (edited) field.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }, [edited, value]);
  // Any change to the rows (typing, Add, Remove, a move) is an edit.
  const firstRows = useRef(rows);
  useEffect(() => {
    if (rows !== firstRows.current) setEdited(true);
  }, [rows]);

  // Check the rows as the form is sent: the first problem is named at its row and the send is stopped.
  // The form's own checks (FormChecks) still run for its other fields.
  useEffect(() => {
    const form = field.current?.form;
    if (!form) return;
    const sent = (event: SubmitEvent) => {
      const found = kind.check(rows);
      setProblem(found);
      if (found) setSentBack(null);
      if (!found) return;
      event.preventDefault();
      const row = rows[found.row];
      if (row) document.getElementById(firstId(row, found.row))?.focus();
    };
    form.addEventListener("submit", sent, true);
    return () => form.removeEventListener("submit", sent, true);
  }, [kind, rows]);

  function add() {
    if (full) return;
    const row = keyed(kind.empty());
    setRows([...rows, row]);
    setAnnouncement(`${kind.nameOf(row, rows.length)} added.`);
    requestAnimationFrame(() => document.getElementById(firstId(row, rows.length))?.focus());
  }

  function addPasted() {
    const added = kind.parse(pasted).map(keyed);
    if (added.length === 0) return;
    const kept = rows.filter((row) => kind.format([row]) !== "");
    const next = [...kept, ...added].slice(0, max ?? Infinity);
    setRows(next);
    setPasted("");
    const count = next.length - kept.length;
    setAnnouncement(count < added.length ? `${count} of ${added.length} added: that's the most, ${max}.` : `${count} added.`);
  }

  return (
    <fieldset className="grid gap-3" aria-describedby={[problem || error ? errorId : "", hintId ?? ""].filter(Boolean).join(" ") || undefined}>
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      {hint ? (
        <div id={hintId} className="grid gap-1 text-sm text-muted-foreground">
          {hint}
        </div>
      ) : null}
      {problem || error ? (
        <p id={errorId} role={problem ? "alert" : undefined} className="text-sm font-medium text-destructive">
          {problem ? `${kind.nameOf(rows[problem.row], problem.row)}: ${problem.message}` : error}
        </p>
      ) : null}
      <textarea ref={field} name={name} value={value} readOnly hidden />
      <ol className="grid gap-2" ref={listRef}>
        {rows.map((row, index) => {
          const invalid = problem ? problem.row === index : sentBack === index;
          const rowName = kind.nameOf(row, index);
          return (
            <li key={row.key} data-row={row.key} data-invalid={invalid ? "" : undefined} className="grid gap-2 rounded-md border p-3 data-[invalid]:border-destructive">
              <div className="flex flex-wrap items-end gap-3">
                {renderRow({
                  row,
                  index,
                  name: rowName,
                  id: rowId(row),
                  firstId: firstId(row, index),
                  invalid,
                  describedBy: invalid ? errorId : undefined,
                  update: (change) => {
                    setRows(rows.map((other, i) => (i === index ? { ...other, ...change } : other)));
                    if (invalid) {
                      setProblem(null);
                      setSentBack(null);
                    }
                  },
                })}
                <div className="flex flex-wrap gap-2">
                  {movable ? (
                    <>
                      <Button variant="outline" size="sm" {...moveButton(index, "up")}>
                        Move up
                      </Button>
                      <Button variant="outline" size="sm" {...moveButton(index, "down")}>
                        Move down
                      </Button>
                    </>
                  ) : null}
                  <Button type="button" variant="outline" size="sm" data-control="remove" onClick={() => remove(index, "remove")}>
                    Remove<span className="sr-only">{` ${rowName}`}</span>
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={add} disabled={full} ref={fallbackRef}>
          {addLabel}
        </Button>
        {full ? <p className="text-sm text-muted-foreground">{`That's the most: ${max}.`}</p> : null}
      </div>
      {pasteMany ? (
        <details className="grid gap-2">
          <summary className="cursor-pointer text-sm font-medium">{pasteMany.label}</summary>
          <div className="mt-2 grid gap-2">
            <Label htmlFor={`${id}-paste`}>Lines to add</Label>
            <p id={`${id}-paste-hint`} className="text-sm text-muted-foreground">
              {pasteMany.hint}
            </p>
            <Textarea
              id={`${id}-paste`}
              rows={8}
              spellCheck={false}
              className="font-mono text-sm"
              value={pasted}
              aria-describedby={`${id}-paste-hint`}
              onChange={(event) => setPasted(event.target.value)}
            />
            <Button type="button" variant="outline" onClick={addPasted} className="justify-self-start">
              Add these
            </Button>
          </div>
        </details>
      ) : null}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </fieldset>
  );
}
