"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { similarTagOf } from "@/media/tag-names";
import { TagField, type KnownTag } from "./tag-field";
import { ANY_UPLOAD, formatSize, UPLOAD_TAGS_HINT, UPLOAD_TAGS_LABEL, type UploadKinds } from "@/media/media-display";
import { LIMITS } from "@/admin/forms/rules";

type Props = {
  /** Where one file is sent (the `upload-one` route). */
  action: string;
  /** The library's address, to show the new items in when all are in (unless `onUploaded` takes them). */
  library: string;
  /** Called with the new items' ids when all are in, instead of opening the library (the media browser's Upload tab). */
  onUploaded?: (ids: string[]) => void;
  known: readonly KnownTag[];
  /** The files offered to choose; any kind unless the media browser asks for one. */
  kinds?: UploadKinds;
  /** The plain upload form, shown until the page's script runs and wherever it doesn't. */
  children: ReactNode;
  /** Keep to the plain form, such as when it is showing why its last upload was refused. */
  plain?: boolean;
};

type Row = { key: number; file: File; altText: string; progress: number; state: "waiting" | "sending" | "done" | "refused"; message?: string; id?: string };

/** The `upload-one` route's answer: the new item's id, or why it was refused. */
type Answer = { id?: string; error?: string; field?: string | null; detail?: string | null; message?: string };

const NOT_THROUGH = "The upload didn't go through. Check the connection and try again.";

/** One file sent with its progress reported; resolves with the server's JSON answer. */
function send(action: string, body: FormData, onProgress: (percent: number) => void) {
  return new Promise<Answer>((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", action);
    request.responseType = "json";
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(Math.round((event.loaded / event.total) * 100));
    request.onload = () => {
      const answer = request.response as Answer | null;
      // A signed-out session answers with the sign-in page (followed as a redirect), not JSON.
      if (!answer) resolve({ message: "You seem to be signed out. Sign in again in another tab, then upload again." });
      else resolve(request.status === 200 ? answer : { ...answer, id: undefined });
    };
    request.onerror = () => resolve({ message: NOT_THROUGH });
    request.onabort = () => resolve({ message: NOT_THROUGH });
    request.send(body);
  });
}

/**
 * Drag and drop (or choose) many files, give them tags, and each image its alt text, then send them
 * one at a time with a progress bar each. Keyboard users choose files with the button. Without
 * script, the plain upload form (`children`) does the same in one go.
 */
export function MediaUploader({ action, library, known, kinds = ANY_UPLOAD, children, plain = false, onUploaded }: Props) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const [rows, setRows] = useState<Row[]>([]);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState("");
  // A refusal of the batch's tags shows on the tag field, and the batch stops until they're changed.
  const [tagRefusal, setTagRefusal] = useState<Answer | null>(null);
  // The tag field takes focus as its refusal shows (in the same commit, so nothing reads the message before focus moves).
  useLayoutEffect(() => {
    if (tagRefusal) document.getElementById("upload-tags")?.focus();
  }, [tagRefusal]);
  // Every item in so far, across tries, for the library to show (and check for copies) at the end.
  const added = useRef<string[]>([]);
  const chooser = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const nextKey = useRef(0);
  const id = useId();

  if (!enhanced || plain) return <>{children}</>;

  const add = (files: FileList | null) => {
    const added = [...(files ?? [])].map((file) => ({ key: nextKey.current++, file, altText: "", progress: 0, state: "waiting" as const }));
    setRows((now) => [...now.filter((row) => row.state !== "done"), ...added]);
    if (added.length) setSaid(`${added.length} ${added.length === 1 ? "file" : "files"} added to the upload.`);
  };
  const change = (key: number, update: Partial<Row>) => setRows((now) => now.map((row) => (row.key === key ? { ...row, ...update } : row)));

  async function upload() {
    const shared = new FormData(form.current!);
    setSending(true);
    setTagRefusal(null);
    let refused = 0;
    for (const row of rows.filter((one) => one.state === "waiting" || one.state === "refused")) {
      change(row.key, { state: "sending", progress: 0, message: undefined });
      const body = new FormData();
      body.append("file", row.file);
      for (const tags of shared.getAll("tags")) body.append("tags", tags);
      if (shared.get("createSimilar")) body.append("createSimilar", "on");
      body.append("altText", row.altText);
      const answer = await send(action, body, (progress) => change(row.key, { progress }));
      if (answer.id) {
        added.current.push(answer.id);
        change(row.key, { state: "done", progress: 100, id: answer.id });
      } else if (answer.field === "tags") {
        // The same tags would be refused for the rest too: stop, and say so on the tag field.
        change(row.key, { state: "waiting", progress: 0 });
        setTagRefusal(answer);
        setSending(false);
        setSaid(`${answer.message ?? "Those tags were refused."} Nothing more was uploaded.`);
        return;
      } else {
        refused += 1;
        change(row.key, { state: "refused", message: answer.message ?? "Refused." });
      }
    }
    setSending(false);
    const count = added.current.length;
    if (refused === 0 && count > 0 && onUploaded) {
      onUploaded([...added.current]);
      added.current = [];
      setRows([]);
      return;
    }
    if (refused === 0 && count > 0) {
      window.location.assign(`${library}?uploaded=${count}&added=${added.current.slice(0, 50).join(",")}`);
      return;
    }
    setSaid(`${count} uploaded, ${refused} refused. The refused ones say why; change them and upload again.`);
  }

  const waiting = rows.filter((row) => row.state === "waiting" || row.state === "refused").length;
  return (
    <form
      ref={form}
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (waiting > 0 && !sending) void upload();
      }}
    >
      <div
        className={`grid justify-items-center gap-2 rounded-lg border-2 border-dashed p-8 text-center ${dragging ? "border-primary bg-accent" : "border-input"}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          add(event.dataTransfer.files);
        }}
      >
        <p className="font-medium">Drag files here</p>
        <p className="text-sm text-muted-foreground">or</p>
        <Button ref={chooser} type="button" variant="secondary" onClick={() => picker.current?.click()} aria-describedby={`${id}-kinds`}>
          Choose files
        </Button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={kinds.accept}
          onChange={(event) => {
            add(event.target.files);
            event.target.value = "";
          }}
        />
        <p id={`${id}-kinds`} className="text-sm text-muted-foreground">
          {kinds.says}
        </p>
      </div>

      {rows.length > 0 ? (
        <ul className="grid gap-3" aria-label="Files to upload">
          {rows.map((row) => (
            <li key={row.key} className="grid gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium break-all">{row.file.name}</span>
                <span className="text-sm text-muted-foreground">{formatSize(row.file.size)}</span>
              </div>
              {row.file.type.startsWith("image/") && row.state !== "done" ? (
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-alt-${row.key}`}>{`Alt text for ${row.file.name}`}</Label>
                  <Input
                    id={`${id}-alt-${row.key}`}
                    value={row.altText}
                    maxLength={LIMITS.altText}
                    disabled={row.state === "sending"}
                    onChange={(event) => change(row.key, { altText: event.target.value })}
                    aria-describedby={row.message ? `${id}-alt-hint ${id}-why-${row.key}` : `${id}-alt-hint`}
                  />
                </div>
              ) : null}
              <div className="flex items-center gap-3">
                <progress className="h-2 w-full accent-primary" max={100} value={row.progress} aria-label={`${row.file.name} uploaded`} />
                <span className="w-24 shrink-0 text-sm" aria-hidden="true">
                  {row.state === "done" ? "Uploaded" : row.state === "refused" ? "Refused" : row.state === "sending" ? `${row.progress}%` : "Waiting"}
                </span>
                {row.state === "waiting" || row.state === "refused" ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={sending}
                    onClick={() => {
                      setRows((now) => now.filter((one) => one.key !== row.key));
                      chooser.current?.focus();
                    }}
                  >
                    Remove<span className="sr-only">{` ${row.file.name}`}</span>
                  </Button>
                ) : null}
              </div>
              {row.message ? <p id={`${id}-why-${row.key}`} className="text-sm font-medium text-destructive">{`${row.file.name}: ${row.message}`}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p id={`${id}-alt-hint`} hidden={!rows.some((row) => row.file.type.startsWith("image/"))} className="text-sm text-muted-foreground">
        Say what each image shows, for people who can&apos;t see it. You can add it later, but images need it before a Page or Content item using them goes live.
      </p>

      <TagField
        id="upload-tags"
        label={UPLOAD_TAGS_LABEL}
        hint={UPLOAD_TAGS_HINT}
        initial={[]}
        known={known}
        error={tagRefusal?.message ?? null}
        similar={similarTagOf({ error: tagRefusal?.error, detail: tagRefusal?.detail ?? undefined })}
      />
      <Button type="submit" className="justify-self-start" disabled={sending || waiting === 0}>
        {sending ? "Uploading…" : waiting > 1 ? `Upload ${waiting} files` : "Upload"}
      </Button>
      <p role="status" className="text-sm font-medium">
        {said}
      </p>
    </form>
  );
}
