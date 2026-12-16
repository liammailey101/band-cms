import { counterOf } from "@/admin/forms/rules";
import { CharacterCount, FIELD_GROUP } from "./field";
import { QuestionRows } from "./question-rows";
import { WhenInput } from "./when-input";
import type { SettingsField } from "@/components/definition";
import type { ContentType } from "@/db/schema";
import type { MediaPickerOptions } from "../media-summary";
import { MediaField } from "./media-field";
import { RichTextEditor } from "./rich-text-editor";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { Textarea } from "../ui/textarea";

type Props = {
  /** Makes field ids unique when several settings forms share a screen. */
  idPrefix: string;
  fields: SettingsField[];
  values: Record<string, string>;
  /** Every problem the server found with the last attempt; each field with one is marked and shows its message (see FormChecks). */
  problems?: { field: string; message: string }[];
  /** The one field to mark as wrong, with the message to read out. It gets focus when the screen loads. For forms not yet using `problems`. */
  invalid?: { field: string; message: string } | null;
  /** For media settings: the items already chosen, and where the media browser finds the rest (see mediaPickerOptions). */
  media?: MediaPickerOptions;
  /** For content settings: the Artist's items of each Content type to pick from. */
  content?: ContentOptions;
};

export type ContentOptions = Partial<Record<ContentType, { id: string; title: string }[]>>;

const INPUT_TYPES: Partial<Record<SettingsField["kind"], string>> = { number: "number", url: "url" };

/**
 * The settings form of any Component, built from its field list: the Page
 * builder never needs to know which Component it is editing. A field's
 * message shows above it (GOV.UK pattern); one with a `check` has a place for
 * the browser's message too, and one with a `count` a counter.
 */
export function SettingsFields({ idPrefix, fields, values, problems, invalid, media, content }: Props) {
  return (
    <>
      {fields.map((field) => {
        const id = `${idPrefix}-${field.name}`;
        const message = problems ? problems.find((p) => p.field === field.name)?.message : invalid?.field === field.name ? invalid.message : undefined;
        const value = values[field.name] ?? "";
        const counter = field.count ? counterOf(field.count, value.trim().length) : null;
        const describedBy = [message ? `${id}-error` : "", field.hint ? `${id}-hint` : "", counter ? `${id}-count` : ""].filter(Boolean).join(" ") || undefined;
        const common = {
          id,
          name: field.name,
          "aria-describedby": describedBy,
          "aria-invalid": message ? true : undefined,
          // With an error summary, the summary takes focus instead.
          autoFocus: !problems && !!message,
          "data-check": field.check,
          "data-count": field.count,
          "data-warn": field.warn,
          "data-messages": field.messages ? JSON.stringify(field.messages) : undefined,
        };
        const error =
          message || field.check ? (
            <p id={`${id}-error`} hidden={!message} className="text-sm font-medium text-destructive">
              {message}
            </p>
          ) : null;
        const notes = (
          <>
            {counter ? <CharacterCount id={id} counter={counter} /> : null}
            {field.warn ? <p id={`${id}-warning`} hidden className="text-sm font-medium text-amber-700 dark:text-amber-400" /> : null}
          </>
        );

        if (field.kind === "checkbox") {
          return (
            <div key={field.name} className="grid gap-2">
              {error}
              <div className="flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-primary" defaultChecked={value === "on"} {...common} />
                <Label htmlFor={id}>{field.label}</Label>
              </div>
              <FieldNotes id={id} hint={field.hint} />
            </div>
          );
        }
        if (field.kind === "media") {
          return (
            <div key={field.name} data-invalid={message ? "" : undefined} className={FIELD_GROUP}>
              <span id={`${id}-label`} className="text-sm leading-none font-medium">
                {field.label}
              </span>
              <FieldNotes id={id} hint={field.hint} />
              {error}
              {media ? (
                <MediaField
                  id={id}
                  labelId={`${id}-label`}
                  name={field.name}
                  accept={field.accept}
                  initial={media.chosen.find((item) => item.id === value && item.kind === field.accept) ?? null}
                  browse={media.browse}
                  upload={media.upload}
                  describedBy={describedBy}
                  invalid={!!message}
                  autoFocus={common.autoFocus}
                />
              ) : null}
            </div>
          );
        }
        if (field.kind === "rich-text") {
          return (
            <div key={field.name} data-invalid={message ? "" : undefined} className={FIELD_GROUP}>
              <RichTextEditor
                id={id}
                name={field.name}
                label={field.label}
                hint={field.hint}
                error={error}
                defaultValue={value}
                describedBy={describedBy}
                invalid={!!message}
                autoFocus={common.autoFocus}
                browse={media?.browse}
                upload={media?.upload}
              />
            </div>
          );
        }
        if (field.kind === "textarea" && field.rows === "enquiry-questions") {
          return (
            <div key={field.name} data-invalid={message ? "" : undefined} className={FIELD_GROUP}>
              <QuestionRows id={id} name={field.name} label={field.label} textHint={field.hint} text={value} error={message} />
            </div>
          );
        }
        return (
          <div key={field.name} data-invalid={message ? "" : undefined} className={FIELD_GROUP}>
            <Label htmlFor={id}>{field.label}</Label>
            <FieldNotes id={id} hint={field.hint} />
            {error}
            {field.kind === "textarea" ? (
              <Textarea rows={4} defaultValue={value} {...common} />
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
            ) : field.kind === "date" || field.kind === "time" ? (
              <WhenInput type={field.kind} defaultValue={value} {...common} />
            ) : (
              <Input type={INPUT_TYPES[field.kind] ?? "text"} defaultValue={value} className={field.short ? "max-w-60" : undefined} {...common} />
            )}
            {notes}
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
