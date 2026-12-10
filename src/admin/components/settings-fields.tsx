import type { SettingsField } from "@/components/definition";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { Textarea } from "../ui/textarea";

type Props = {
  /** Makes field ids unique when several settings forms share a screen. */
  idPrefix: string;
  fields: SettingsField[];
  values: Record<string, string>;
  /** The field to mark as wrong, with the message to read out. It gets focus when the screen loads. */
  invalid?: { field: string; message: string } | null;
};

/**
 * The settings form of any Component, built from its field list: the Page
 * builder never needs to know which Component it is editing.
 */
export function SettingsFields({ idPrefix, fields, values, invalid }: Props) {
  return (
    <>
      {fields.map((field) => {
        const id = `${idPrefix}-${field.name}`;
        const isInvalid = invalid?.field === field.name;
        const describedBy = [field.hint ? `${id}-hint` : "", isInvalid ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
        const common = {
          id,
          name: field.name,
          "aria-describedby": describedBy,
          "aria-invalid": isInvalid || undefined,
          autoFocus: isInvalid,
        };
        const value = values[field.name] ?? "";

        if (field.kind === "checkbox") {
          return (
            <div key={field.name} className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-primary" defaultChecked={value === "on"} {...common} />
              <Label htmlFor={id}>{field.label}</Label>
              <FieldNotes id={id} hint={field.hint} error={isInvalid ? invalid!.message : undefined} />
            </div>
          );
        }
        return (
          <div key={field.name} className="grid gap-2">
            <Label htmlFor={id}>{field.label}</Label>
            {field.kind === "textarea" || field.kind === "rich-text" ? (
              <Textarea rows={field.kind === "rich-text" ? 8 : 4} defaultValue={value} {...common} />
            ) : field.kind === "select" ? (
              <NativeSelect defaultValue={value} {...common}>
                {field.options.map((option) => (
                  <NativeSelectOption key={option.value} value={option.value}>
                    {option.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : (
              <Input
                type={field.kind === "number" ? "number" : field.kind === "url" ? "url" : "text"}
                defaultValue={value}
                {...common}
              />
            )}
            <FieldNotes id={id} hint={field.hint} error={isInvalid ? invalid!.message : undefined} />
          </div>
        );
      })}
    </>
  );
}

function FieldNotes({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  return (
    <>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
}
