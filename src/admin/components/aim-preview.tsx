"use client";

import { useEffect, useRef, useState } from "react";
import { AIM_SOURCE, type AimMessage } from "@/components/aim-picker";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { FIELD_GROUP } from "./field";

/**
 * Click-to-aim on the refining screen (#212). The preview of the Site's
 * Drafts reports which part was clicked; the aim field shows it and sends it
 * with the next suggestion. The same parts are listed in the field, so the
 * aim can be chosen (and cleared) by keyboard too, and the preview outlines
 * whichever is chosen. Messages go only to and from the preview's own address.
 */

const FRAME_ID = "design-preview-frame";
const previewWindow = () => (document.getElementById(FRAME_ID) as HTMLIFrameElement | null)?.contentWindow ?? null;

type Aimed = { componentId: string; part: string | null };

function tellPreview(siteOrigin: string, componentId: string | null) {
  previewWindow()?.postMessage({ source: AIM_SOURCE, componentId } satisfies AimMessage, siteOrigin);
}

/** What the suggestion is aimed at: a part picked from the list or clicked in the preview, and a way to clear it. */
export function AimField({ parts, siteOrigin, error }: { parts: { id: string; label: string }[]; siteOrigin: string; error: string | null }) {
  const [aimed, setAimed] = useState<Aimed | null>(null);
  const select = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const data = event.data as AimMessage | null;
      // Only from the preview beside it, not any other page of the Site.
      if (event.origin !== siteOrigin || event.source !== previewWindow() || data?.source !== AIM_SOURCE) return;
      setAimed(data.componentId && parts.some((p) => p.id === data.componentId) ? { componentId: data.componentId, part: data.part ?? null } : null);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [parts, siteOrigin]);

  function choose(componentId: string) {
    setAimed(componentId ? { componentId, part: null } : null);
    tellPreview(siteOrigin, componentId || null);
  }

  const chosen = aimed ? parts.find((p) => p.id === aimed.componentId) : undefined;
  return (
    <div className={`${FIELD_GROUP} gap-2`} data-invalid={error ? "" : undefined}>
      <Label htmlFor="step-aim">Aim at a part (optional)</Label>
      <p id="step-aim-hint" className="text-sm text-muted-foreground">
        Click a part of the preview, or choose it here, to aim your suggestion at it, such as &ldquo;this banner: make it full width&rdquo;.
      </p>
      <p id="step-aim-error" className="text-sm font-medium text-destructive" hidden={!error}>
        {error}
      </p>
      <NativeSelect
        ref={select}
        id="step-aim"
        name="aim"
        value={aimed?.componentId ?? ""}
        onChange={(event) => choose(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[error ? "step-aim-error" : "", "step-aim-hint", "step-aim-status"].filter(Boolean).join(" ")}
      >
        <NativeSelectOption value="">Nothing: the whole Site</NativeSelectOption>
        {parts.map((part) => (
          <NativeSelectOption key={part.id} value={part.id}>
            {part.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <input type="hidden" name="aimPart" value={aimed?.part ?? ""} />
      <div className="flex flex-wrap items-center gap-2">
        <p id="step-aim-status" role="status" className="text-sm">
          {chosen ? `Aimed at ${chosen.label}${aimed?.part ? `, the part styled .${aimed.part}` : ""}.` : "Not aimed: the suggestion is about the whole Site."}
        </p>
        {chosen ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              choose("");
              // The button goes once nothing is aimed: focus moves to the list rather than being lost.
              select.current?.focus();
            }}
          >
            Clear aim
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The Drafts preview, at desktop or phone width, outlining the part aimed at. */
export function AimPreviewFrame({ src, title }: { src: string; title: string }) {
  const [width, setWidth] = useState<"desktop" | "phone">("desktop");
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Preview width">
        {(["desktop", "phone"] as const).map((view) => (
          <Button key={view} type="button" variant={width === view ? "default" : "outline"} size="sm" aria-pressed={width === view} onClick={() => setWidth(view)}>
            {view === "desktop" ? "Desktop" : "Phone"}
          </Button>
        ))}
      </div>
      <iframe
        id={FRAME_ID}
        src={src}
        title={title}
        className={`h-[75vh] min-h-[32rem] rounded-md border bg-white ${width === "phone" ? "w-[390px] max-w-full justify-self-center" : "w-full"}`}
      />
    </div>
  );
}
