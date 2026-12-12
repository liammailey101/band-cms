"use client";

import type { VideoSource } from "@/db/schema";
import { Button } from "../ui/button";
import { WhenInput } from "./when-input";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import type { MediaPickerOptions } from "../media-summary";
import { MediaField } from "./media-field";
import { Textarea } from "../ui/textarea";
import { useReorderableRows } from "./use-reorderable-rows";

export type EditorVideo = {
  source: VideoSource;
  ref: string;
  title: string;
  description: string;
  /** "1979-12-10", or "" for none. */
  date: string;
  /** Uploads: the captions file's media id as saved, or "" for none (the captions field keeps any change). */
  captions: string;
  /** What its Remove checkbox posts (src/admin/video-gallery-form.ts). */
  removeKey: string;
  /** Where it comes from, such as "YouTube video dQw4w9WgXcQ" or the uploaded file's title. */
  label: string;
  /** Where to watch it (YouTube, Vimeo) or its media library page. */
  href: string;
};

type Row = EditorVideo & { key: number };

/** A video's input that a refusal can be about. */
export type VideoField = "title" | "date" | "captions";

type Props = {
  idPrefix: string;
  videos: EditorVideo[];
  /** The captions files already chosen for uploads, and where the media browser finds others. */
  captions: MediaPickerOptions;
  /**
   * Why the videos were refused, and which video (1, 2, ...) when known: that
   * video's input at fault gets focus, else the first video's.
   */
  error?: { message: string; video: number; field: VideoField };
};

/**
 * The videos of the Video gallery form, posted in order as repeated
 * `videoSource`, `videoRef`, `videoTitle`, `videoDescription`, `videoDate`
 * and `videoCaptions` fields; a ticked `videoRemove` takes a video out on save.
 * Reordered by dragging a video's handle or with Move up and Move down
 * (src/admin/components/use-reorderable-rows.ts).
 */
export function VideoListEditor({ idPrefix, videos, captions, error }: Props) {
  const { rows, setRows, announcement, listRef, moveButton, dragHandle, dropTarget } = useReorderableRows<Row>(
    () => videos.map((video, i) => ({ ...video, key: i })),
    (row) => row.title || row.label,
  );
  const errorId = `${idPrefix}-videos-error`;
  const errorIndex = error && error.video >= 1 && error.video <= videos.length ? error.video - 1 : 0;
  const errorProps = (index: number, field: VideoField) =>
    error && index === errorIndex && error.field === field
      ? { "aria-invalid": true as const, "aria-describedby": errorId }
      : {};
  const hintId = `${idPrefix}-videos-hint`;

  function update(index: number, change: Partial<Row>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  return (
    <fieldset id={`${idPrefix}-videos`} tabIndex={-1} className="grid gap-3 outline-none" aria-describedby={error ? `${hintId} ${errorId}` : hintId}>
      <legend className="mb-1 text-base font-semibold">{`Videos (${rows.length})`}</legend>
      <p id={hintId} className="text-sm text-muted-foreground">
        In the order shown. Drag a video by its handle, or use Move up and Move down. Give each a title: screen readers use it to name the player. Uploaded videos need captions for visitors who can&apos;t hear them: upload a WebVTT (.vtt) file to the media library, then choose it. Tick Remove to take a video out when you save.
      </p>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error.video ? `Video ${error.video}: ${error.message}` : error.message}
        </p>
      ) : null}
      {rows.length === 0 ? <p className="text-sm">No videos yet. Add links or uploaded videos below.</p> : null}
      <ol className="grid gap-3" ref={listRef}>
        {rows.map((row, index) => {
          const id = `${idPrefix}-video-${row.key}`;
          const name = row.title || row.label;
          return (
            <li key={row.key} className="flex flex-wrap items-start gap-3 rounded-md border p-3" {...dropTarget(index)}>
              <input type="hidden" name="videoSource" value={row.source} />
              <input type="hidden" name="videoRef" value={row.ref} />
              <span {...dragHandle(index)} className="cursor-grab select-none self-center px-1 text-muted-foreground" title="Drag to reorder" aria-hidden="true">
                ⠿
              </span>
              <div className="grid min-w-56 flex-1 gap-2">
                <p className="text-sm font-medium">
                  {`${index + 1}. `}
                  <a href={row.href} className="underline underline-offset-4" target={row.source === "upload" ? undefined : "_blank"} rel="noreferrer">
                    {row.label}
                    {row.source === "upload" ? null : <span className="sr-only"> (opens in a new tab)</span>}
                  </a>
                </p>
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-title`}>
                    Title<span className="sr-only">{` of video ${index + 1}`}</span>
                  </Label>
                  <Input
                    id={`${id}-title`}
                    name="videoTitle"
                    value={row.title}
                    maxLength={200}
                    onChange={(event) => update(index, { title: event.target.value })}
                    {...errorProps(index, "title")}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-description`}>
                    Description<span className="sr-only">{` of video ${index + 1}`}</span>
                  </Label>
                  <Textarea
                    id={`${id}-description`}
                    name="videoDescription"
                    value={row.description}
                    maxLength={2000}
                    rows={2}
                    onChange={(event) => update(index, { description: event.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-date`}>
                    Date<span className="sr-only">{` of video ${index + 1}`}</span> <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <WhenInput
                    id={`${id}-date`}
                    name="videoDate"
                    type="date"
                    value={row.date}
                    onChange={(event) => update(index, { date: event.target.value })}
                    {...errorProps(index, "date")}
                  />
                </div>
                {row.source === "upload" ? (
                  <div className="grid gap-1">
                    <span id={`${id}-captions-label`} className="text-sm leading-none font-medium">
                      Captions<span className="sr-only">{` of video ${index + 1}`}</span>
                    </span>
                    <MediaField
                      id={`${id}-captions`}
                      labelId={`${id}-captions-label`}
                      name="videoCaptions"
                      accept="file"
                      format="captions"
                      initial={captions.chosen.find((file) => file.id === row.captions) ?? null}
                      browse={captions.browse}
                      upload={captions.upload}
                      invalid={!!errorProps(index, "captions")["aria-invalid"]}
                      describedBy={errorProps(index, "captions")["aria-describedby"]}
                    />
                  </div>
                ) : (
                  <input type="hidden" name="videoCaptions" value="" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" {...moveButton(index, "up")}>
                  Move up
                </Button>
                <Button variant="outline" size="sm" {...moveButton(index, "down")}>
                  Move down
                </Button>
                <span className="flex items-center gap-2">
                  <input type="checkbox" id={`${id}-remove`} name="videoRemove" value={row.removeKey} className="size-4 accent-primary" />
                  <Label htmlFor={`${id}-remove`}>
                    Remove<span className="sr-only">{`: ${name}`}</span>
                  </Label>
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </fieldset>
  );
}
