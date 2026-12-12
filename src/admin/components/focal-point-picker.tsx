"use client";

import { useState } from "react";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";

type Props = {
  action: string;
  /** A copy of the photo to click on. */
  src: string;
  /** The focal point now, as percentages; null for the middle. */
  x: number | null;
  y: number | null;
  error?: string | null;
};

/**
 * Choose the important part of a photo, which Sites keep in view when they crop it. Click the photo
 * to place the point, or type how far across and down it is; the boxes work without a pointer and
 * without JavaScript.
 */
export function FocalPointPicker({ action, src, x, y, error }: Props) {
  // Kept as typed, so a box can be cleared while typing; the marker shows the last whole number.
  const [typed, setTyped] = useState({ x: String(x ?? 50), y: String(y ?? 50) });
  const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
  const shown = (value: string) => (value.trim() === "" || Number.isNaN(Number(value)) ? 50 : clamp(Number(value)));
  const point = { x: shown(typed.x), y: shown(typed.y) };
  const describedBy = ["focal-hint", error ? "focal-error" : ""].filter(Boolean).join(" ");
  return (
    <form method="post" action={action} className="grid gap-3">
      <p id="focal-hint" className="text-sm text-muted-foreground">
        Click the part of the photo that matters most, such as a face. Where a Site crops the photo (heroes, cards), that part stays in view.
      </p>
      <div className="relative w-full max-w-md cursor-crosshair overflow-hidden rounded-md border">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt=""
          className="block w-full"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setTyped({ x: String(clamp(((event.clientX - box.left) / box.width) * 100)), y: String(clamp(((event.clientY - box.top) / box.height) * 100)) });
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_2px_rgb(0_0_0/0.75)]"
          style={{ left: `${point.x}%`, top: `${point.y}%` }}
        />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-2">
          <Label htmlFor="focal-x">Across (%)</Label>
          <Input
            id="focal-x"
            name="x"
            type="number"
            min={0}
            max={100}
            className="w-24"
            value={typed.x}
            onChange={(event) => setTyped({ ...typed, x: event.target.value })}
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="focal-y">Down (%)</Label>
          <Input
            id="focal-y"
            name="y"
            type="number"
            min={0}
            max={100}
            className="w-24"
            value={typed.y}
            onChange={(event) => setTyped({ ...typed, y: event.target.value })}
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
          />
        </div>
        <Button type="submit" variant="secondary">
          Save focal point
        </Button>
        {x !== null ? (
          <Button type="submit" name="reset" value="yes" variant="ghost">
            Back to the middle
          </Button>
        ) : null}
      </div>
      {error ? (
        <p id="focal-error" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}
