"use client";

import { useRef } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { useReorderableRows } from "./use-reorderable-rows";
import type { MediaPickerOptions } from "../media-summary";
import type { ReleaseTrack, TrackAudioPart } from "@/db/schema";
import { MediaField } from "./media-field";

type Row = { key: number; title: string; length: string; lyrics: string; audio: string; part: TrackAudioPart };

type Props = {
  idPrefix: string;
  tracks: ReleaseTrack[];
  /** The audio files already chosen, and where the media browser finds others; no audio fields without it. */
  media?: MediaPickerOptions;
  /** The message to read out when the tracklist was refused; the first title gets focus. */
  error?: string;
};

/**
 * The tracklist of the Release form: one row per track, posted in order as
 * repeated `trackTitle`, `trackLength`, `trackLyrics`, `trackAudio` (a media
 * id or "") and `trackAudioPart` fields. Tracks are
 * reordered by dragging a row's handle, or (WCAG 2.5.7, and for keyboard
 * users) with its Move up and Move down buttons; each move is read out.
 * Without JavaScript the rows still post as they are.
 */
export function TrackListEditor({ idPrefix, tracks, media, error }: Props) {
  const nextKey = useRef(tracks.length + 1);
  const { rows, setRows, announcement, setAnnouncement, remove, listRef, fallbackRef, moveButton, dragHandle, dropTarget } = useReorderableRows<Row>(
    () =>
      (tracks.length ? tracks : [{ title: "", length: null, lyrics: "" }]).map((t: ReleaseTrack, i) => ({
        key: i,
        title: t.title,
        length: t.length ?? "",
        lyrics: t.lyrics,
        audio: t.audio?.media ?? "",
        part: t.audio?.part ?? "full",
      })),
    (row) => row.title || "Untitled track",
  );
  const errorId = `${idPrefix}-tracks-error`;

  function update(index: number, change: Partial<Row>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  function add() {
    setRows([...rows, { key: nextKey.current++, title: "", length: "", lyrics: "", audio: "", part: "full" }]);
    setAnnouncement(`Track ${rows.length + 1} added.`);
  }

  return (
    <fieldset id={`${idPrefix}-tracks`} tabIndex={-1} className="grid gap-3 outline-none" aria-describedby={error ? `${idPrefix}-tracks-hint ${errorId}` : `${idPrefix}-tracks-hint`}>
      <legend className="mb-1 text-sm font-medium">Tracklist</legend>
      <p id={`${idPrefix}-tracks-hint`} className="text-sm text-muted-foreground">
        In running order. Drag a track by its handle, or use Move up and Move down. Empty rows are left out.
      </p>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <ol className="grid gap-3" ref={listRef}>
        {rows.map((row, index) => {
          const id = `${idPrefix}-track-${row.key}`;
          const name = row.title || `track ${index + 1}`;
          return (
            <li
              key={row.key}
              className="grid gap-2 rounded-md border p-3"
              {...dropTarget(index)}
            >
              <div className="flex flex-wrap items-end gap-3">
                <span
                  {...dragHandle(index)}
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
                  <Button variant="outline" size="sm" {...moveButton(index, "up")}>
                    Move up
                  </Button>
                  <Button variant="outline" size="sm" {...moveButton(index, "down")}>
                    Move down
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => remove(index, "title")} aria-label={`Remove: ${name}`}>
                    Remove
                  </Button>
                </div>
              </div>
              {media ? (
                <div className="flex flex-wrap items-start gap-4">
                  <div className="grid min-w-56 flex-1 gap-1">
                    <span id={`${id}-audio-label`} className="text-sm font-medium">{`Audio for track ${index + 1}`}</span>
                    <MediaField
                      id={`${id}-audio`}
                      labelId={`${id}-audio-label`}
                      name="trackAudio"
                      accept="audio"
                      initial={media.chosen.find((item) => item.id === row.audio && item.kind === "audio") ?? null}
                      browse={media.browse}
                      upload={media.upload}
                      onChange={(chosen) => update(index, { audio: chosen ?? "" })}
                    />
                  </div>
                  {row.audio ? (
                    <fieldset className="grid gap-1">
                      <legend className="text-sm font-medium">
                        It plays<span className="sr-only">{` (track ${index + 1})`}</span>
                      </legend>
                      {(["full", "clip"] as const).map((part) => (
                        <label key={part} className="flex items-center gap-2 text-sm">
                          <input
                            type="radio"
                            className="size-4 accent-primary"
                            name={`${id}-part`}
                            checked={row.part === part}
                            onChange={() => update(index, { part })}
                          />
                          {part === "full" ? "The whole track" : "A clip"}
                        </label>
                      ))}
                      <input type="hidden" name="trackAudioPart" value={row.part} />
                    </fieldset>
                  ) : (
                    <input type="hidden" name="trackAudioPart" value={row.part} />
                  )}
                </div>
              ) : (
                <>
                  <input type="hidden" name="trackAudio" value={row.audio} />
                  <input type="hidden" name="trackAudioPart" value={row.part} />
                </>
              )}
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
      <Button type="button" variant="secondary" onClick={add} className="justify-self-start" ref={fallbackRef}>
        Add a track
      </Button>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </fieldset>
  );
}
