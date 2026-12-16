import type { ComponentProps, ReactNode } from "react";
import { counterOf, type CheckName, type LIMITS } from "../forms/rules";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

type Props = ComponentProps<typeof Input> & {
  label: string;
  id: string;
  hint?: ReactNode;
  suffix?: ReactNode;
  /** Why the last attempt was refused because of this field: marks it invalid and shows the reason above it. */
  error?: string | null;
  /** In a form with an error summary (FormChecks), which takes focus instead of the field. */
  summarised?: boolean;
  /** The always-true rule the browser checks as you leave the field (see FormChecks); the server checks it again. */
  check?: CheckName;
  /** Show a character counter against this limit. */
  count?: keyof typeof LIMITS;
};

/** A field's label, notes and box; a red left border while it shows a problem (`data-invalid`). */
export const FIELD_GROUP = "grid gap-2 data-[invalid]:border-l-4 data-[invalid]:border-destructive data-[invalid]:pl-3";

/** A labelled text input, with an optional hint read out with it and text after the input (such as a domain). */

export function Field({ label, id, hint, suffix, error, summarised, check, count, ...input }: Props) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const counter = count ? counterOf(count, String(input.defaultValue ?? input.value ?? "").trim().length) : null;
  const describedBy = [errorId, hintId, counter ? `${id}-count` : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <div data-invalid={error ? "" : undefined} className={FIELD_GROUP}>
      <Label htmlFor={id}>{label}</Label>
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error || check ? (
        <p id={`${id}-error`} hidden={!error} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Input
          id={id}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          autoFocus={!summarised && !!error}
          data-check={check}
          data-count={count}
          {...input}
        />
        {suffix ? <span className="text-sm text-muted-foreground whitespace-nowrap">{suffix}</span> : null}
      </div>
      {counter ? <CharacterCount id={id} counter={counter} /> : null}
    </div>
  );
}

/** A field's character counter (`<id>-count`), which FormChecks updates as you type: amber near the limit, red past it, hidden (and empty) until near it. */
export function CharacterCount({ id, counter }: { id: string; counter: ReturnType<typeof counterOf> }) {
  return (
    <p
      id={`${id}-count`}
      hidden={!counter.shown}
      data-state={counter.state}
      className="text-sm text-muted-foreground data-[state=near]:text-amber-700 data-[state=over]:font-medium data-[state=over]:text-destructive dark:data-[state=near]:text-amber-400"
    >
      {counter.shown ? counter.text : null}
    </p>
  );
}
