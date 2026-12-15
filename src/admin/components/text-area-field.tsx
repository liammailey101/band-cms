import { FIELD_GROUP } from "./field";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

/** A labelled text box, as `Field` is for one line; its form's FormChecks shows any problem in the summary. */
export function TextAreaField({
  id,
  name,
  label,
  hint,
  maxLength,
  rows,
  error,
  required,
  focusOnError,
}: {
  id: string;
  name: string;
  label: string;
  hint: string;
  maxLength: number;
  rows: number;
  error: string | null;
  required?: boolean;
  /** In a form with no error summary: a refusal puts focus here, as `Field` does. */
  focusOnError?: boolean;
}) {
  return (
    <div data-invalid={error ? "" : undefined} className={FIELD_GROUP}>
      <Label htmlFor={id}>{label}</Label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <Textarea
        id={id}
        name={name}
        rows={rows}
        maxLength={maxLength}
        required={required}
        autoFocus={focusOnError && !!error}
        aria-describedby={[error ? `${id}-error` : "", `${id}-hint`].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
      />
    </div>
  );
}

