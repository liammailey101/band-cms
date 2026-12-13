"use client";

import { useRef, useState } from "react";
import type { MediaKind } from "@/db/schema";
import { MEDIA_KIND_WORDS, type MediaFormat, type MediaSummary } from "../media-summary";
import { Button } from "../ui/button";
import { MediaBrowser } from "./media-browser";

type Props = {
  /** The Choose button's id: the error summary links to it. */
  id: string;
  /** The id of the field's label text, which names the Choose button along with its own words. */
  labelId: string;
  name: string;
  accept: MediaKind;
  /** The item chosen when the form loaded, if any. */
  initial: MediaSummary | null;
  /** The browse route the media browser loads from. */
  browse: string;
  /** Where the browser's Upload new tab sends files; no tab without it. */
  upload?: string;
  /** Narrower than the kind: only captions files. */
  format?: MediaFormat;
  describedBy?: string;
  invalid?: boolean;
  autoFocus?: boolean;
  /** Told the id chosen, or null when removed. */
  onChange?: (id: string | null) => void;
};

/**
 * One media setting: the chosen item as a card (thumbnail, title, a note if it needs alt text) with
 * Change and Remove, or a "Choose photo" button when there is none. Choosing opens the media
 * browser; focus comes back to the button that opened it. Posts the item's id as `name`.
 */
export function MediaField({ id, labelId, name, accept, initial, browse, upload, format, describedBy, invalid, autoFocus, onChange }: Props) {
  const [chosen, setChosenState] = useState<MediaSummary | null>(initial);
  function setChosen(item: MediaSummary | null) {
    setChosenState(item);
    onChange?.(item?.id ?? null);
  }
  const [browsing, setBrowsing] = useState(false);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const words = MEDIA_KIND_WORDS[format ?? accept];

  function closed() {
    setBrowsing(false);
    requestAnimationFrame(() => chooseButton.current?.focus());
  }

  return (
    <div className="grid gap-2">
      <input type="hidden" name={name} value={chosen?.id ?? ""} />
      {chosen ? (
        <div className="flex items-start gap-3 rounded-md border p-2">
          {chosen.thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={chosen.thumbnail} alt="" className="size-20 shrink-0 rounded object-cover" />
          ) : null}
          <div className="grid min-w-0 gap-1 text-sm">
            <p className="font-medium break-words">{chosen.title}</p>
            {chosen.needsAltText ? (
              <a href={chosen.href} target="_blank" rel="noopener" className="font-medium text-destructive underline underline-offset-4">
                Needs alt text before it can be published<span className="sr-only">{`: ${chosen.title} (opens the media library in a new tab)`}</span>
              </a>
            ) : null}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{`No ${words.one} chosen.`}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          ref={chooseButton}
          id={id}
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          aria-labelledby={`${id} ${labelId}`}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          autoFocus={autoFocus}
          onClick={() => setBrowsing(true)}
        >
          {chosen ? `Change ${words.one}` : `Choose ${words.one}`}
        </Button>
        {chosen ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setChosen(null);
              chooseButton.current?.focus();
            }}
          >
            Remove<span className="sr-only">{` ${chosen.title}`}</span>
          </Button>
        ) : null}
      </div>
      {browsing ? <MediaBrowser browse={browse} upload={upload} accept={accept} format={format} onChoose={([item]) => setChosen(item)} onClose={closed} /> : null}
    </div>
  );
}
