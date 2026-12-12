import { FIELD_GROUP } from "./field";
import { Label } from "../ui/label";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";

type Props = {
  id: string;
  name: string;
  label: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  hint?: string;
  /** Why the last attempt was refused because of this field: marks it invalid, reads the reason out and puts focus here. */
  error?: string | null;
  /** In a form with an error summary (FormChecks), which takes focus instead of the field. */
  summarised?: boolean;
};

/** A labelled drop-down list, with an optional hint and error read out with it (GOV.UK order: label, hint, error, list). */
export function SelectField({ id, name, label, options, defaultValue, hint, error, summarised }: Props) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div data-invalid={error ? "" : undefined} className={`content-start ${FIELD_GROUP}`}>
      <Label htmlFor={id}>{label}</Label>
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <NativeSelect
        id={id}
        name={name}
        defaultValue={defaultValue}
        aria-describedby={[errorId, hintId].filter(Boolean).join(" ") || undefined}
        aria-invalid={error ? true : undefined}
        autoFocus={!summarised && !!error}
      >
        {options.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}
