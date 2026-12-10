import type { ComponentProps, ReactNode } from "react";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

type Props = ComponentProps<typeof Input> & { label: string; id: string; hint?: ReactNode; suffix?: ReactNode };

/** A labelled text input, with an optional hint read out with it and text after the input (such as a domain). */
export function Field({ label, id, hint, suffix, ...input }: Props) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input id={id} aria-describedby={hintId} {...input} />
        {suffix ? <span className="text-sm text-muted-foreground whitespace-nowrap">{suffix}</span> : null}
      </div>
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
