"use client";

import { useState, type ComponentProps } from "react";
import { whenInWords, type WhenKind } from "../forms/when-words";
import { Input } from "../ui/input";

type Props = Omit<ComponentProps<"input">, "type"> & { id: string; type: WhenKind };

/**
 * A date or time box (the browser's own picker) with its value written out under it, day first
 * ("Thursday 3 December 2026"), since browsers may show the box month first. Screen readers hear it
 * with the box's description.
 */
export function WhenInput({ type, id, value, defaultValue, onChange, className, ...props }: Props) {
  const [typed, setTyped] = useState(String(value ?? defaultValue ?? ""));
  const words = whenInWords(type, value === undefined ? typed : String(value));
  const describedBy = [props["aria-describedby"], `${id}-when`].filter(Boolean).join(" ");
  return (
    <>
      <Input
        {...props}
        id={id}
        type={type}
        value={value}
        defaultValue={defaultValue}
        className={className ?? "w-fit"}
        aria-describedby={describedBy}
        onChange={(event) => {
          setTyped(event.target.value);
          onChange?.(event);
        }}
      />
      <p id={`${id}-when`} className="text-sm text-muted-foreground" hidden={!words}>
        {words}
      </p>
    </>
  );
}
