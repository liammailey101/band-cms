"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { hasLetterOrNumber, matchTag, MAX_TAG_LENGTH, normaliseTag, tagKey } from "@/media/tag-names";
import { FIELD_GROUP } from "./field";

/** One of the Artist's tags, with how many items have it. */
export type KnownTag = { name: string; count: number };

type Props = {
  id: string;
  label: string;
  hint: string;
  /** The item's tags now. */
  initial: readonly string[];
  /** The Artist's tags, most used first. */
  known: readonly KnownTag[];
  error?: string | null;
  /** After a "close to an existing tag" refusal: the typed name and the tag it is close to. */
  similar?: { name: string; tag: string } | null;
  /** The longest tag allowed: media tags' by default. */
  maxLength?: number;
  /**
   * Without JavaScript, a box to tick to create tags close to existing ones. Only where the server
   * refuses close tags (media); elsewhere the close-tag question is the chips' help only.
   */
  similarBox?: boolean;
};

/** The suggestions shown while typing. */
const MAX_SUGGESTIONS = 8;

/**
 * Tags for a media item. Without JavaScript, a text box of tags separated by commas and a box to
 * tick to create tags close to existing ones. With it, chips and a list of the Artist's tags
 * matching what is typed, most used first ("live (212)"); a tag close to an existing one asks
 * "Use that instead?" before it is added. Posts `tags` (comma separated) and `createSimilar`.
 */
export function TagField({ id, label, hint, initial, known, error, similar, maxLength = MAX_TAG_LENGTH, similarBox = true }: Props) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const describedBy = [`${id}-hint`, error ? `${id}-error` : ""].filter(Boolean).join(" ");
  // After a close-tag refusal, name both tags; how to go on depends on which field is showing.
  const message = error
    ? similar
      ? `There's already a tag “${similar.tag}”, close to “${similar.name}”. ${enhanced ? `Type ${similar.name} again to choose between them.` : `Use that, or tick the box below to create “${similar.name}” as a new tag.`}`
      : error
    : null;

  return (
    <div className={FIELD_GROUP} data-invalid={error ? "" : undefined}>
      <Label htmlFor={id}>{label}</Label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {message ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {message}
        </p>
      ) : null}
      {enhanced ? (
        <TagChips id={id} describedBy={describedBy} initial={initial} known={known} invalid={!!error} maxLength={maxLength} />
      ) : (
        <>
          <Input id={id} name="tags" defaultValue={initial.join(", ")} aria-describedby={describedBy} aria-invalid={error ? true : undefined} />
          {similarBox ? (
            <div className="flex items-center gap-2">
              <input id={`${id}-similar`} name="createSimilar" type="checkbox" className="size-4 accent-primary" />
              <Label htmlFor={`${id}-similar`}>Create new tags even when close to one already here</Label>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function TagChips({
  id,
  describedBy,
  initial,
  known,
  invalid,
  maxLength,
}: {
  id: string;
  describedBy: string;
  initial: readonly string[];
  known: readonly KnownTag[];
  invalid: boolean;
  maxLength: number;
}) {
  const [chosen, setChosen] = useState<string[]>([...initial]);
  const [text, setText] = useState("");
  const [active, setActive] = useState(-1);
  const [listShown, setListShown] = useState(false);
  const [asking, setAsking] = useState<{ name: string; tag: string } | null>(null);
  const [createdSimilar, setCreatedSimilar] = useState(false);
  const [said, setSaid] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const useExisting = useRef<HTMLButtonElement>(null);
  const listId = `${useId()}-tags`;

  // Matched as tags are, ignoring case, spaces and punctuation: "live-s" finds "live shots".
  const typed = tagKey(text);
  const suggestions = typed ? known.filter((tag) => tagKey(tag.name).includes(typed) && !chosen.includes(tag.name)).slice(0, MAX_SUGGESTIONS) : [];
  const open = listShown && suggestions.length > 0 && !asking;

  useEffect(() => {
    if (asking) useExisting.current?.focus();
  }, [asking]);

  function add(name: string) {
    setChosen((now) => (now.includes(name) ? now : [...now, name]));
    setText("");
    setActive(-1);
    setSaid(`Tag ${name} added.`);
  }

  function addTyped(raw: string) {
    // Commas separate tags when sent, so a pasted comma can't be part of one.
    const name = normaliseTag(raw.replace(/,/g, " ")).slice(0, maxLength);
    if (!hasLetterOrNumber(name)) return;
    const match = matchTag(name, [...known.map((tag) => tag.name), ...chosen]);
    if (match?.kind === "same") return add(match.tag);
    if (match?.kind === "close") return setAsking({ name, tag: match.tag });
    add(name);
  }

  function answer(useTag: boolean) {
    if (!asking) return;
    if (useTag) add(asking.tag);
    else {
      setCreatedSimilar(true);
      add(asking.name);
    }
    setAsking(null);
    input.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && open) {
      event.preventDefault();
      setActive((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp" && open) {
      event.preventDefault();
      setActive((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === "Enter" || event.key === ",") {
      if (!text.trim()) return;
      event.preventDefault();
      if (open && active >= 0) add(suggestions[active].name);
      else addTyped(text);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setListShown(false);
    } else if (event.key === "Backspace" && !text && chosen.length > 0) {
      remove(chosen[chosen.length - 1]);
    }
  }

  function remove(name: string) {
    setChosen((now) => now.filter((tag) => tag !== name));
    setSaid(`Tag ${name} removed.`);
    // Its button goes with it, so focus goes back to the typing box.
    input.current?.focus();
  }

  return (
    <div className="grid gap-2">
      {/* A tag typed but not yet added goes too, checked like the rest. */}
      <input type="hidden" name="tags" value={[...chosen, text].join(",")} />
      {createdSimilar ? <input type="hidden" name="createSimilar" value="on" /> : null}
      {chosen.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Tags chosen">
          {chosen.map((name) => (
            <li key={name} className="inline-flex items-center gap-1 rounded-full border bg-accent px-3 py-1 text-sm text-accent-foreground">
              {name}
              <button type="button" onClick={() => remove(name)} aria-label={`Remove tag ${name}`} className="ml-1 inline-flex size-6 items-center justify-center rounded-full hover:bg-muted">
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="relative">
        <Input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          aria-describedby={`${describedBy} ${id}-keys`}
          aria-invalid={invalid ? true : undefined}
          autoComplete="off"
          value={text}
          maxLength={maxLength}
          onChange={(event) => {
            setText(event.target.value);
            setActive(-1);
            setListShown(true);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setActive(-1);
            setListShown(false);
          }}
        />
        <ul id={listId} role="listbox" aria-label="Tags already used" hidden={!open} className="absolute inset-x-0 top-11 z-30 max-h-64 overflow-auto rounded-lg border bg-popover p-1 shadow-popover">
          {suggestions.map((tag, index) => (
            <li
              key={tag.name}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className="cursor-pointer rounded-md px-2 py-1.5 aria-selected:bg-accent aria-selected:text-accent-foreground hover:bg-muted"
              onMouseDown={(event) => {
                event.preventDefault();
                add(tag.name);
              }}
            >
              {`${tag.name} (${tag.count.toLocaleString("en-GB")})`}
            </li>
          ))}
        </ul>
      </div>
      <p id={`${id}-keys`} className="text-xs text-muted-foreground">
        Press Enter or type a comma to add a tag.
      </p>
      {asking ? (
        <div role="group" aria-labelledby={`${id}-asking`} className="grid gap-3 rounded-lg border-2 border-primary bg-card p-3">
          <p id={`${id}-asking`} className="text-sm">
            There&apos;s already a tag <strong>{asking.tag}</strong>. Use that instead?
          </p>
          <div className="flex flex-wrap gap-2">
            <Button ref={useExisting} type="button" size="sm" onClick={() => answer(true)}>
              {`Use ${asking.tag}`}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => answer(false)}>
              {`Create ${asking.name} as a new tag`}
            </Button>
          </div>
        </div>
      ) : null}
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}
