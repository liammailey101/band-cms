"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { adminPortalRoot } from "./admin-portal-root";
import type { MediaKind } from "@/db/schema";
import { LIMITS } from "../forms/rules";
import { WORKSPACE_ERROR_MESSAGES } from "../workspace-error";
import { MEDIA_KIND_WORDS, type MediaBrowsePage, type MediaFormat, type MediaSummary } from "../media-summary";
import { UPLOAD_KINDS } from "@/media/media-display";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { MediaUploader } from "./media-uploader";

type Props = {
  /** The browse route (`media/browse`). */
  browse: string;
  /** The kind of media to choose. */
  accept: MediaKind;
  /** Narrower than the kind: only captions files. */
  format?: MediaFormat;
  /** Where new files are sent from the Upload new tab (`media/upload-one`); no tab without it. */
  upload?: string;
  /** Whether several can be chosen at once (in the order they are picked). */
  multiple?: boolean;
  /** Called with what was chosen; the browser then closes. */
  onChoose: (items: MediaSummary[]) => void;
  /** Called when the browser closes, chosen or not. Focus goes back to whatever opened it. */
  onClose: () => void;
};

/** How long typing pauses before the search runs. */
const SEARCH_PAUSE_MS = 300;

/**
 * The media browser: a large modal `<dialog>` over the form with the Artist's media of one kind,
 * searched, filtered by tag and paged, and a big preview of the item in focus with its details.
 * The page behind is inert while it is open; Escape or Cancel closes it.
 */
export function MediaBrowser({ browse, accept, format, upload, multiple = false, onChoose, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const words = MEDIA_KIND_WORDS[format ?? accept];
  const [tab, setTab] = useState<"library" | "upload">("library");
  const tabs = useRef<HTMLDivElement>(null);
  // What happened to the last upload, said in the status line.
  const [uploadSaid, setUploadSaid] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<MediaBrowsePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const searchBox = useRef<HTMLInputElement>(null);
  const [previewed, setPreviewed] = useState<MediaSummary | null>(null);
  const [picked, setPicked] = useState<MediaSummary[]>([]);

  useEffect(() => {
    dialog.current?.showModal();
    searchBox.current?.focus();
  }, []);

  // The search runs once typing pauses.
  useEffect(() => {
    if (q.trim() === search) return;
    const timer = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [q, search]);

  const load = useCallback(
    async (signal: AbortSignal) => {
      const params = new URLSearchParams({ type: accept, page: String(page), ...(format ? { format } : {}), ...(search ? { q: search } : {}), ...(tag ? { tag } : {}) });
      setLoading(true);
      setFailed(false);
      try {
        const response = await fetch(`${browse}?${params}`, { signal, headers: { accept: "application/json" } });
        // A signed-out session answers with the sign-in page, not JSON.
        if (!response.ok || !response.headers.get("content-type")?.includes("json")) throw new Error(`browse answered ${response.status}`);
        const found = (await response.json()) as MediaBrowsePage;
        if (signal.aborted) return;
        setResult(found);
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    // `attempt` makes Try again load the same page again.
    [accept, browse, format, page, search, tag, attempt],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  /** New uploads are chosen (those of the kind being chosen), and the library shows from its first page again. */
  async function uploaded(ids: string[]) {
    setTab("library");
    setQ("");
    setSearch("");
    setTag("");
    setPage(1);
    setAttempt((n) => n + 1);
    requestAnimationFrame(() => searchBox.current?.focus());
    const params = new URLSearchParams({ type: accept, ids: ids.join(","), ...(format ? { format } : {}) });
    let arrived: MediaSummary[] = [];
    try {
      const response = await fetch(`${browse}?${params}`, { headers: { accept: "application/json" } });
      if (response.ok && response.headers.get("content-type")?.includes("json")) arrived = ((await response.json()) as MediaBrowsePage).items;
    } catch {
      // Said below: none of them could be chosen.
    }
    const usable = multiple ? arrived : arrived.slice(0, 1);
    if (usable.length > 0) {
      setPicked((now) => (multiple ? [...now, ...usable.filter((item) => !now.some((one) => one.id === item.id))] : usable));
      setPreviewed(usable[0]);
    }
    const others = ids.length - arrived.length;
    setUploadSaid(
      [
        `Uploaded ${ids.length === 1 ? "1 file" : `${ids.length} files`}.`,
        usable.length > 0 ? `${usable.length === 1 ? `1 ${words.one}` : `${usable.length} ${words.many}`} chosen.` : "",
        others > 0 ? `${others === 1 ? "1 isn't a" : `${others} aren't`} ${others === 1 ? words.one : words.many}, so ${others === 1 ? "it" : "they"} can't be chosen here; ${others === 1 ? "it's" : "they're"} in the media library.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  /** Arrow keys move between the two tabs, as in any tab list. */
  function tabKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "library" : event.key === "End" ? "upload" : tab === "library" ? "upload" : "library";
    setTab(next);
    requestAnimationFrame(() => tabs.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus());
  }

  /** An item changed in place (its alt text): shown changed everywhere in the browser. */
  function changed(item: MediaSummary) {
    setResult((now) => (now ? { ...now, items: now.items.map((one) => (one.id === item.id ? item : one)) } : now));
    setPicked((now) => now.map((one) => (one.id === item.id ? item : one)));
    setPreviewed(item);
  }

  const isPicked = (item: MediaSummary) => picked.some((one) => one.id === item.id);
  function choose(item: MediaSummary) {
    setPreviewed(item);
    if (multiple) setPicked((now) => (now.some((one) => one.id === item.id) ? now.filter((one) => one.id !== item.id) : [...now, item]));
    else setPicked([item]);
  }
  function finish() {
    if (picked.length === 0) return;
    onChoose(picked);
    dialog.current?.close();
  }

  const status = failed
    ? `The ${words.many} couldn't be loaded. Check the connection, or sign in again, and try again.`
    : loading || !result
      ? `Loading ${words.many}…`
      : result.total === 0
        ? `No ${words.many} found.`
        : `Showing ${result.first}–${result.last} of ${result.total} ${result.total === 1 ? words.one : words.many}`;
  const tabButton = (name: "library" | "upload", label: string) => (
    <Button
      type="button"
      role="tab"
      data-tab={name}
      id={`${id}-${name}-tab`}
      aria-selected={tab === name}
      aria-controls={`${id}-${name}`}
      tabIndex={tab === name ? 0 : -1}
      variant={tab === name ? "secondary" : "ghost"}
      size="sm"
      onClick={() => setTab(name)}
    >
      {label}
    </Button>
  );

  // In a portal: the browser has forms of its own (uploads, alt text), and forms can't nest.
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      onKeyDown={keepFocusInside}
      // Rendered in a portal, but React still bubbles its events up the tree it was opened from: keep the
      // browser's own forms' events away from the form around the field that opened it (its checks).
      onSubmit={stopHere}
      onInput={stopHere}
      onChange={stopHere}
      onBlur={stopHere}
      className="m-auto h-[min(56rem,calc(100dvh-2rem))] w-[min(80rem,calc(100vw-2rem))] max-w-none rounded-xl border bg-popover p-0 text-popover-foreground shadow-popover backdrop:bg-black/60"
    >
      <div className="grid h-full grid-rows-[auto_1fr_auto]">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            {multiple ? `Choose ${words.many}` : `Choose a ${words.one}`}
          </h2>
          {upload ? (
            <div ref={tabs} role="tablist" aria-label="Choose from" onKeyDown={tabKeys} className="flex gap-1 rounded-lg border p-1">
              {tabButton("library", "Media library")}
              {tabButton("upload", "Upload new")}
            </div>
          ) : null}
          <Button type="button" variant="ghost" size="sm" onClick={() => dialog.current?.close()}>
            Close
          </Button>
        </div>

        {tab === "upload" && upload ? (
          <div id={`${id}-upload`} role="tabpanel" aria-labelledby={`${id}-upload-tab`} className="min-h-0 overflow-auto p-5">
            <MediaUploader action={upload} library="" known={result?.tags ?? []} kinds={UPLOAD_KINDS[format ?? accept]} onUploaded={(ids) => void uploaded(ids)}>
              <p>Uploading needs JavaScript.</p>
            </MediaUploader>
          </div>
        ) : null}
        <div
          id={`${id}-library`}
          hidden={tab !== "library"}
          {...(upload ? { role: "tabpanel", "aria-labelledby": `${id}-library-tab` } : {})}
          className="grid min-h-0 grid-rows-[auto_1fr]"
        >
        <div className="flex flex-wrap items-end gap-3 border-b px-5 py-3">
          <div className="grid gap-1">
            <Label htmlFor={`${id}-q`}>Search</Label>
            <Input ref={searchBox} id={`${id}-q`} type="search" value={q} onChange={(event) => setQ(event.target.value)} autoComplete="off" className="w-64" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${id}-tag`}>Tag</Label>
            <NativeSelect
              id={`${id}-tag`}
              value={tag}
              onChange={(event) => {
                setTag(event.target.value);
                setPage(1);
              }}
            >
              <NativeSelectOption value="">All tags</NativeSelectOption>
              {(result?.tags ?? []).map(({ name }) => (
                <NativeSelectOption key={name} value={name}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <p role="status" className="ml-auto text-sm text-muted-foreground">
            {uploadSaid ? `${uploadSaid} ` : ""}
            {status}
          </p>
          {failed ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          ) : null}
        </div>

        <div className="grid min-h-0 lg:grid-cols-[1fr_22rem]">
          <div className="min-h-0 overflow-auto p-5">
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3" aria-label={`The ${words.many}`}>
              {(result?.items ?? []).map((item) => {
                const order = picked.findIndex((one) => one.id === item.id);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={multiple ? isPicked(item) : undefined}
                      data-picked={isPicked(item) ? "" : undefined}
                      onClick={() => choose(item)}
                      className="grid w-full gap-1 rounded-md border p-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 data-picked:border-primary data-picked:bg-accent"
                    >
                      <span className="relative block aspect-square overflow-hidden rounded bg-muted">
                        {item.thumbnail ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.thumbnail} alt="" className="size-full object-cover" loading="lazy" />
                        ) : (
                          <span className="grid size-full place-items-center p-2 text-center text-xs break-all text-muted-foreground">{item.filename}</span>
                        )}
                        {order >= 0 ? (
                          <span className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground" aria-hidden="true">
                            {multiple ? order + 1 : "✓"}
                          </span>
                        ) : null}
                      </span>
                      <span className="break-words">{item.title}</span>
                      {order >= 0 ? <span className="sr-only">{multiple ? `, chosen ${order + 1} of ${picked.length}` : ", chosen"}</span> : null}
                      {item.needsAltText ? <span className="text-xs font-medium text-destructive">Needs alt text</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            {result && result.pageCount > 1 ? (
              <nav aria-label={`Pages of ${words.many}`} className="mt-4 flex items-center gap-3">
                {/* aria-disabled, not disabled: the button keeps focus on the first and last page. */}
                <Button type="button" variant="outline" size="sm" aria-disabled={result.page <= 1} onClick={() => result.page > 1 && setPage(result.page - 1)}>
                  Previous page
                </Button>
                <span className="text-sm">{`Page ${result.page} of ${result.pageCount}`}</span>
                <Button type="button" variant="outline" size="sm" aria-disabled={result.page >= result.pageCount} onClick={() => result.page < result.pageCount && setPage(result.page + 1)}>
                  Next page
                </Button>
              </nav>
            ) : null}
          </div>

          <aside aria-label="Preview" className="min-h-0 overflow-auto border-t p-5 lg:border-t-0 lg:border-l">
            {previewed ? <MediaPreview key={previewed.id} item={previewed} onChange={changed} /> : <p className="text-sm text-muted-foreground">{`Choose a ${words.one} to see it here.`}</p>}
          </aside>
        </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t px-5 py-3">
          {multiple ? <p className="mr-auto text-sm">{`${picked.length} chosen`}</p> : null}
          <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="button" onClick={finish} disabled={picked.length === 0}>
            {multiple ? `Use ${picked.length === 1 ? `this ${words.one}` : `these ${picked.length} ${words.many}`}` : `Use this ${words.one}`}
          </Button>
        </div>
      </div>
    </dialog>,
    adminPortalRoot(),
  );
}

function stopHere(event: SyntheticEvent) {
  event.stopPropagation();
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), video[controls], audio[controls], [tabindex]:not([tabindex="-1"])';

/** Tab from the last control goes to the first, and Shift+Tab from the first to the last, so focus never leaves the open dialog (not even for the browser's own toolbar). */
function keepFocusInside(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab") return;
  const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((control) => control.offsetParent !== null);
  if (controls.length === 0) return;
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/** A big copy of one item with its details; an image that needs alt text can be given it here. */
function MediaPreview({ item, onChange }: { item: MediaSummary; onChange: (item: MediaSummary) => void }) {
  const [saved, setSaved] = useState(false);
  const savedLine = useRef<HTMLParagraphElement>(null);
  // The form goes once the alt text is saved: focus moves to the line saying so, not to the page.
  useEffect(() => {
    if (saved) savedLine.current?.focus();
  }, [saved]);
  return (
    <div className="grid gap-3">
      <div className="overflow-hidden rounded-md border bg-muted">
        {item.kind === "image" && item.preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.preview} alt={item.altText ?? ""} className="w-full" />
        ) : item.kind === "video" && item.preview ? (
          <video controls preload="metadata" src={item.preview} className="w-full" />
        ) : item.kind === "audio" && item.preview ? (
          <audio controls preload="metadata" src={item.preview} className="w-full p-3" />
        ) : (
          <p className="p-4 text-sm break-all">{item.filename}</p>
        )}
      </div>
      <h3 className="font-semibold break-words">{item.title}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">File</dt>
        <dd className="break-all">{item.filename}</dd>
        <dt className="text-muted-foreground">Size</dt>
        <dd>{item.width ? `${item.size} · ${item.width} × ${item.height} pixels` : item.size}</dd>
        {item.kind === "image" ? (
          <>
            <dt className="text-muted-foreground">Alt text</dt>
            <dd className={item.needsAltText ? "font-medium text-destructive" : undefined}>{item.altText ?? (item.needsAltText ? "Needs alt text" : "Decorative")}</dd>
          </>
        ) : null}
        {item.caption ? (
          <>
            <dt className="text-muted-foreground">Caption</dt>
            <dd>{item.caption}</dd>
          </>
        ) : null}
        {item.credit ? (
          <>
            <dt className="text-muted-foreground">Credit</dt>
            <dd>{item.credit}</dd>
          </>
        ) : null}
      </dl>
      {item.needsAltText ? (
        <AltTextForm
          item={item}
          onSaved={(changed) => {
            onChange(changed);
            setSaved(true);
          }}
        />
      ) : null}
      <p ref={savedLine} tabIndex={-1} role="status" className="text-sm font-medium outline-none">
        {saved ? "Alt text saved." : ""}
      </p>
      <a href={item.href} target="_blank" rel="noopener" className="text-sm underline underline-offset-4">
        Open in the media library<span className="sr-only"> (new tab)</span>
      </a>
    </div>
  );
}

/** Alt text for an image that needs it, saved straight to the media library. */
function AltTextForm({ item, onSaved }: { item: MediaSummary; onSaved: (item: MediaSummary) => void }) {
  const id = useId();
  const [altText, setAltText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLInputElement>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!altText.trim()) {
      setError(WORKSPACE_ERROR_MESSAGES["alt-text-missing"]);
      box.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`${item.href}/alt-text`, { method: "POST", body: new FormData(event.currentTarget), headers: { accept: "application/json" } });
      const answer = response.headers.get("content-type")?.includes("json") ? ((await response.json()) as { altText?: string | null; needsAltText?: boolean; message?: string }) : null;
      if (!response.ok || !answer) {
        setError(answer?.message ?? "The alt text wasn't saved. Check the connection, or sign in again, and try again.");
        box.current?.focus();
        return;
      }
      onSaved({ ...item, altText: answer.altText ?? null, needsAltText: answer.needsAltText ?? false });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-2 rounded-md border border-destructive/40 p-3" noValidate>
      <Label htmlFor={`${id}-alt`}>Alt text</Label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        Say what the photo shows, for people who can&apos;t see it. It&apos;s needed before anything using it can be published.
      </p>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <Input
        ref={box}
        id={`${id}-alt`}
        name="altText"
        value={altText}
        maxLength={LIMITS.altText}
        onChange={(event) => setAltText(event.target.value)}
        aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
        aria-invalid={error ? true : undefined}
      />
      <Button type="submit" size="sm" variant="secondary" className="justify-self-start" disabled={saving}>
        {saving ? "Saving…" : "Save alt text"}
      </Button>
    </form>
  );
}
