import type { SettingsField } from "@/components/definition";
import type { ContentType, MediaKind } from "@/db/schema";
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
  /** For media settings: the Artist's media library, and where to show a thumbnail of the chosen item. */
  media?: { options: MediaOption[]; thumbnail: (id: string) => string | null };
  /** For content settings: the Artist's items of each Content type to pick from. */
  content?: ContentOptions;
};

export type ContentOptions = Partial<Record<ContentType, { id: string; title: string }[]>>;

export type MediaOption = { id: string; title: string; kind: MediaKind; needsAltText: boolean };

const INPUT_TYPES: Partial<Record<SettingsField["kind"], string>> = { number: "number", url: "url", date: "date", time: "time" };

/**
 * The settings form of any Component, built from its field list: the Page
 * builder never needs to know which Component it is editing.
 */
export function SettingsFields({ idPrefix, fields, values, invalid, media, content }: Props) {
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
            ) : field.kind === "media" ? (
              <MediaPicker field={field} value={value} common={common} media={media} />
            ) : field.kind === "content" ? (
              <NativeSelect defaultValue={(content?.[field.contentType] ?? []).some((o) => o.id === value) ? value : ""} {...common}>
                <NativeSelectOption value="">{field.emptyLabel}</NativeSelectOption>
                {(content?.[field.contentType] ?? []).map((option) => (
                  <NativeSelectOption key={option.id} value={option.id}>
                    {option.title}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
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
                type={INPUT_TYPES[field.kind] ?? "text"}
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

export function FieldNotes({ id, hint, error }: { id: string; hint?: string; error?: string }) {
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

function MediaPicker({
  field,
  value,
  common,
  media,
}: {
  field: Extract<SettingsField, { kind: "media" }>;
  value: string;
  common: Record<string, unknown>;
  media: Props["media"];
}) {
  const options = (media?.options ?? []).filter((option) => option.kind === field.accept);
  const chosen = options.find((option) => option.id === value);
  const thumbnail = chosen ? media?.thumbnail(chosen.id) : null;
  return (
    <div className="grid gap-2">
      <NativeSelect defaultValue={chosen ? value : ""} {...common}>
        <NativeSelectOption value="">None</NativeSelectOption>
        {options.map((option) => (
          <NativeSelectOption key={option.id} value={option.id}>
            {option.needsAltText ? `${option.title} (needs alt text)` : option.title}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbnail} alt="" className="h-24 w-auto self-start rounded-md border object-cover" />
      ) : null}
      {chosen?.needsAltText ? (
        <p className="text-sm font-medium text-destructive">This image needs alt text in the media library before it can be published.</p>
      ) : null}
      {options.length === 0 ? <p className="text-sm text-muted-foreground">The media library has nothing of this kind yet.</p> : null}
    </div>
  );
}
