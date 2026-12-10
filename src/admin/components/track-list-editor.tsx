"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

type Track = { title: string; length: string | null; lyrics: string };
type Row = { key: number; title: string; length: string; lyrics: string };

type Props = {
  idPrefix: string;
  tracks: Track[];
  /** The message to read out when the tracklist was refused; the first title gets focus. */
  error?: string;
};

/**
 * The tracklist of the Release form: one row per track, posted in order as
 * repeated `trackTitle`, `trackLength` and `trackLyrics` fields. Tracks are
 * reordered by dragging a row's handle, or (WCAG 2.5.7, and for keyboard
 * users) with its Move up and Move down buttons; each move is read out.
 * Without JavaScript the rows still post as they are.
 */
export function TrackListEditor({ idPrefix, tracks, error }: Props) {
  const nextKey = useRef(tracks.length + 1);
  const [rows, setRows] = useState<Row[]>(() =>
    (tracks.length ? tracks : [{ title: "", length: null, lyrics: "" }]).map((t, i) => ({ key: i, title: t.title, length: t.length ?? "", lyrics: t.lyrics })),
  );
  const [announcement, setAnnouncement] = useState("");
  const dragged = useRef<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  /** Where keyboard focus goes after a move or removal, so it never drops to the page (WCAG 2.4.3). */
  const [focusAfter, setFocusAfter] = useState<{ key: number; control: "up" | "down" | "title" } | { key: null } | null>(null);

  useEffect(() => {
    if (!focusAfter) return;
    if (focusAfter.key === null) {
      addButton.current?.focus();
    } else {
      const row = list.current?.querySelector(`[data-track="${focusAfter.key}"]`);
      const wanted = row?.querySelector<HTMLElement>(`[data-control="${focusAfter.control}"]:not(:disabled)`);
      // A track moved to the top or bottom has its button disabled: the other one takes focus.
      (wanted ?? row?.querySelector<HTMLElement>(`[data-control="${focusAfter.control === "up" ? "down" : "up"}"]:not(:disabled)`))?.focus();
    }
    setFocusAfter(null);
  }, [focusAfter]);
  const errorId = `${idPrefix}-tracks-error`;

  function move(from: number, to: number): number | undefined {
    if (to < 0 || to >= rows.length || from === to) return undefined;
    const next = [...rows];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    setRows(next);
    setAnnouncement(`${row.title || "Untitled track"} moved to position ${to + 1} of ${next.length}.`);
    return row.key;
  }

  function update(index: number, change: Partial<Row>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  function add() {
    setRows([...rows, { key: nextKey.current++, title: "", length: "", lyrics: "" }]);
    setAnnouncement(`Track ${rows.length + 1} added.`);
  }

  function remove(index: number) {
    const removed = rows[index];
    const neighbour = rows[index + 1] ?? rows[index - 1];
    setRows(rows.filter((_, i) => i !== index));
    setFocusAfter(neighbour ? { key: neighbour.key, control: "title" } : { key: null });
    setAnnouncement(`${removed.title || "Untitled track"} removed.`);
  }

  const onDrop = (index: number) => (event: DragEvent) => {
    event.preventDefault();
    if (dragged.current !== null) move(dragged.current, index);
    dragged.current = null;
  };

  return (
    <fieldset className="grid gap-3" aria-describedby={error ? `${idPrefix}-tracks-hint ${errorId}` : `${idPrefix}-tracks-hint`}>
      <legend className="mb-1 text-sm font-medium">Tracklist</legend>
      <p id={`${idPrefix}-tracks-hint`} className="text-sm text-muted-foreground">
        In running order. Drag a track by its handle, or use Move up and Move down. Empty rows are left out.
      </p>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <ol className="grid gap-3" ref={list}>
        {rows.map((row, index) => {
          const id = `${idPrefix}-track-${row.key}`;
          const name = row.title || `track ${index + 1}`;
          return (
            <li
              key={row.key}
              data-track={row.key}
              className="grid gap-2 rounded-md border p-3"
              onDragOver={(event) => event.preventDefault()}
              onDrop={onDrop(index)}
            >
              <div className="flex flex-wrap items-end gap-3">
                <span
                  draggable
                  onDragStart={(event) => {
                    dragged.current = index;
                    event.dataTransfer.effectAllowed = "move";
                    // Firefox starts a drag only when it carries data.
                    event.dataTransfer.setData("text/plain", row.title);
                  }}
                  className="cursor-grab select-none self-center px-1 text-muted-foreground"
                  title="Drag to reorder"
                  aria-hidden="true"
                >
                  ⠿
                </span>
                <span className="self-center text-sm tabular-nums text-muted-foreground" aria-hidden="true">
                  {index + 1}.
                </span>
                <div className="grid min-w-48 flex-1 gap-1">
                  <Label htmlFor={`${id}-title`}>{`Track ${index + 1} title`}</Label>
                  <Input
                    id={`${id}-title`}
                    name="trackTitle"
                    data-control="title"
                    value={row.title}
                    maxLength={200}
                    onChange={(event) => update(index, { title: event.target.value })}
                    aria-invalid={error && index === 0 ? true : undefined}
                    aria-describedby={error && index === 0 ? errorId : undefined}
                    autoFocus={!!error && index === 0}
                  />
                </div>
                <div className="grid w-24 gap-1">
                  <Label htmlFor={`${id}-length`}>
                    Length<span className="sr-only">{` of track ${index + 1}`}</span>
                  </Label>
                  <Input
                    id={`${id}-length`}
                    name="trackLength"
                    value={row.length}
                    placeholder="3:45"
                    maxLength={8}
                    onChange={(event) => update(index, { length: event.target.value })}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" data-control="up"
                    onClick={() => setFocusAfter({ key: move(index, index - 1) ?? row.key, control: "up" })}
                    disabled={index === 0}
                    aria-label={`Move up: ${name}`}>
                    Move up
                  </Button>
                  <Button type="button" variant="outline" size="sm" data-control="down"
                    onClick={() => setFocusAfter({ key: move(index, index + 1) ?? row.key, control: "down" })}
                    disabled={index === rows.length - 1}
                    aria-label={`Move down: ${name}`}>
                    Move down
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => remove(index)} aria-label={`Remove: ${name}`}>
                    Remove
                  </Button>
                </div>
              </div>
              <details>
                <summary className="cursor-pointer text-sm">
                  {row.lyrics ? "Lyrics (added)" : "Lyrics"}
                  <span className="sr-only">{` for ${name}`}</span>
                </summary>
                <Label htmlFor={`${id}-lyrics`} className="sr-only">{`Lyrics for track ${index + 1}`}</Label>
                <Textarea
                  id={`${id}-lyrics`}
                  name="trackLyrics"
                  rows={6}
                  className="mt-2"
                  value={row.lyrics}
                  onChange={(event) => update(index, { lyrics: event.target.value })}
                />
              </details>
            </li>
          );
        })}
      </ol>
      <Button type="button" variant="secondary" onClick={add} className="justify-self-start" ref={addButton}>
        Add a track
      </Button>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </fieldset>
  );
}
