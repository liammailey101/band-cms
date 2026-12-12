"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { TagField, type KnownTag } from "./tag-field";

type Props = {
  /** Where one file is sent (the `upload-one` route). */
  action: string;
  /** The library's address, to show the new items in when all are in. */
  library: string;
  known: readonly KnownTag[];
  /** The plain upload form, shown until the page's script runs and wherever it doesn't. */
  children: ReactNode;
  /** Keep to the plain form, such as when it is showing why its last upload was refused. */
  plain?: boolean;
};

type Row = { key: number; file: File; altText: string; progress: number; state: "waiting" | "sending" | "done" | "refused"; message?: string; id?: string };

const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** One file sent with its progress reported; resolves with the server's JSON answer. */
function send(action: string, body: FormData, onProgress: (percent: number) => void) {
  return new Promise<{ ok: boolean; answer: { id?: string; message?: string } }>((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", action);
    request.responseType = "json";
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(Math.round((event.loaded / event.total) * 100));
    request.onload = () => resolve({ ok: request.status === 200, answer: request.response ?? { message: "The upload didn't go through. Try again." } });
    request.onerror = () => resolve({ ok: false, answer: { message: "The upload didn't go through. Check the connection and try again." } });
    request.send(body);
  });
}

/**
 * Drag and drop (or choose) many files, give them tags, and each image its alt text, then send them
 * one at a time with a progress bar each. Keyboard users choose files with the button. Without
 * script, the plain upload form (`children`) does the same in one go.
 */
export function MediaUploader({ action, library, known, children, plain = false }: Props) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const [rows, setRows] = useState<Row[]>([]);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState("");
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
    const added: string[] = [];
    let refused = 0;
    for (const row of rows.filter((one) => one.state === "waiting" || one.state === "refused")) {
      change(row.key, { state: "sending", progress: 0, message: undefined });
      const body = new FormData();
      body.append("file", row.file);
      for (const tags of shared.getAll("tags")) body.append("tags", tags);
      if (shared.get("createSimilar")) body.append("createSimilar", "on");
      body.append("altText", row.altText);
      const { ok, answer } = await send(action, body, (progress) => change(row.key, { progress }));
      if (ok && answer.id) {
        added.push(answer.id);
        change(row.key, { state: "done", progress: 100, id: answer.id });
      } else {
        refused += 1;
        change(row.key, { state: "refused", message: answer.message ?? "Refused." });
      }
    }
    setSending(false);
    if (refused === 0 && added.length > 0) {
      window.location.assign(`${library}?uploaded=${added.length}&added=${added.join(",")}`);
      return;
    }
    setSaid(`${added.length} uploaded, ${refused} refused. The refused ones say why; change them and upload again.`);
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
        <Button type="button" variant="secondary" onClick={() => picker.current?.click()} aria-describedby={`${id}-kinds`}>
          Choose files
        </Button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/flac,audio/mp4,application/pdf,application/zip,text/vtt,.vtt"
          onChange={(event) => {
            add(event.target.files);
            event.target.value = "";
          }}
        />
        <p id={`${id}-kinds`} className="text-sm text-muted-foreground">
          Images up to 25 MB, video up to 250 MB, audio up to 100 MB, PDF, ZIP or captions up to 50 MB.
        </p>
      </div>

      {rows.length > 0 ? (
        <ul className="grid gap-3" aria-label="Files to upload">
          {rows.map((row) => (
            <li key={row.key} className="grid gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium break-all">{row.file.name}</span>
                <span className="text-sm text-muted-foreground">{sizeOf(row.file.size)}</span>
              </div>
              {row.file.type.startsWith("image/") && row.state !== "done" ? (
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-alt-${row.key}`}>{`Alt text for ${row.file.name}`}</Label>
                  <Input
                    id={`${id}-alt-${row.key}`}
                    value={row.altText}
                    maxLength={500}
                    disabled={row.state === "sending"}
                    onChange={(event) => change(row.key, { altText: event.target.value })}
                    aria-describedby={`${id}-alt-hint`}
                  />
                </div>
              ) : null}
              <div className="flex items-center gap-3">
                <progress className="h-2 w-full accent-primary" max={100} value={row.progress} aria-label={`${row.file.name} uploaded`} />
                <span className="w-24 shrink-0 text-sm" aria-hidden="true">
                  {row.state === "done" ? "Uploaded" : row.state === "refused" ? "Refused" : row.state === "sending" ? `${row.progress}%` : "Waiting"}
                </span>
                {row.state === "waiting" || row.state === "refused" ? (
                  <Button type="button" variant="ghost" size="sm" disabled={sending} onClick={() => setRows((now) => now.filter((one) => one.key !== row.key))}>
                    Remove<span className="sr-only">{` ${row.file.name}`}</span>
                  </Button>
                ) : null}
              </div>
              {row.message ? <p className="text-sm font-medium text-destructive">{`${row.file.name}: ${row.message}`}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p id={`${id}-alt-hint`} hidden={!rows.some((row) => row.file.type.startsWith("image/"))} className="text-sm text-muted-foreground">
        Say what each image shows, for people who can&apos;t see it. You can add it later, but images need it before a Page or Content item using them goes live.
      </p>

      <TagField
        id="upload-tags"
        label="Tags for these files"
        hint="Words to find them by, such as live, 1979 or press. Photos and videos need at least one. You can change each file's tags after."
        initial={[]}
        known={known}
      />
      <Button type="submit" className="justify-self-start" disabled={sending || waiting === 0}>
        {sending ? "Uploading…" : waiting > 1 ? `Upload ${waiting} files` : "Upload"}
      </Button>
      <p role="status" className="sr-only">
        {said}
      </p>
    </form>
  );
}
