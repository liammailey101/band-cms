"use client";

import { useRef, useState } from "react";
import type { MediaKind } from "@/db/schema";
import { MEDIA_KIND_WORDS, type MediaSummary } from "../media-summary";
import { Button } from "../ui/button";
import { MediaBrowser } from "./media-browser";
import { FieldNotes } from "./settings-fields";

type Props = {
  /** The Choose button's id: the error summary links to it. */
  id: string;
  /** Posted once per item, in order. */
  name: string;
  legend: string;
  hint: string;
  accept: MediaKind;
  /** The items chosen when the form loaded, in order. */
  initial: MediaSummary[];
  browse: string;
  /** Where the browser's Upload new tab sends files. */
  upload?: string;
  error?: string;
};

/**
 * Several media items chosen with the media browser, many at a time, kept in the order chosen and
 * posted as repeated `name` fields. Each shows as a small card with Remove.
 */
export function MediaPickList({ id, name, legend, hint, accept, initial, browse, upload, error }: Props) {
  const [items, setItems] = useState<MediaSummary[]>(initial);
  const [browsing, setBrowsing] = useState(false);
  const [said, setSaid] = useState("");
  const chooseButton = useRef<HTMLButtonElement>(null);
  const words = MEDIA_KIND_WORDS[accept];

  function chosen(picked: MediaSummary[]) {
    const added = picked.filter((item) => !items.some((one) => one.id === item.id));
    setItems([...items, ...added]);
    setSaid(`${added.length} ${added.length === 1 ? words.one : words.many} added.`);
  }

  return (
    <fieldset className="grid gap-2" aria-describedby={[`${id}-hint`, error ? `${id}-error` : ""].filter(Boolean).join(" ")}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <FieldNotes id={id} hint={hint} error={error} />
      {items.map((item) => (
        <input key={item.id} type="hidden" name={name} value={item.id} />
      ))}
      {items.length > 0 ? (
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
          {items.map((item, index) => (
            <li key={item.id} className="grid content-start gap-1 rounded-md border p-2 text-sm">
              {item.thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.thumbnail} alt="" className="aspect-square w-full rounded object-cover" loading="lazy" />
              ) : (
                <span className="grid aspect-square place-items-center rounded bg-muted p-2 text-center text-xs break-all text-muted-foreground">{item.filename}</span>
              )}
              <span className="break-words">{`${index + 1}. ${item.title}`}</span>
              {item.needsAltText ? (
                <a href={item.href} target="_blank" rel="noopener" className="font-medium text-destructive underline underline-offset-4">
                  Needs alt text<span className="sr-only">{`: ${item.title} (opens the media library in a new tab)`}</span>
                </a>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-self-start"
                onClick={() => {
                  setItems(items.filter((one) => one.id !== item.id));
                  setSaid(`${item.title} removed.`);
                  chooseButton.current?.focus();
                }}
              >
                Remove<span className="sr-only">{` ${item.title}`}</span>
              </Button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">{`No ${words.many} chosen.`}</p>
      )}
      <Button
        ref={chooseButton}
        id={id}
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onClick={() => setBrowsing(true)}
      >
        {`Choose ${words.many}`}
      </Button>
      <p role="status" className="sr-only">
        {said}
      </p>
      {browsing ? (
        <MediaBrowser
          browse={browse}
          upload={upload}
          accept={accept}
          multiple
          onChoose={chosen}
          onClose={() => {
            setBrowsing(false);
            requestAnimationFrame(() => chooseButton.current?.focus());
          }}
        />
      ) : null}
    </fieldset>
  );
}
