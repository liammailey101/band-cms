import type { ReactNode } from "react";
import { Field, FIELD_GROUP } from "@/admin/components/field";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { BRIEF_NOTE_MAX_LENGTH } from "@/ai/design-brief-images";
import type { InspirationTag } from "@/db/schema";
import { INSPIRATION_TAGS } from "@/wizard/inspiration";

/** Every problem on the image and link forms, by field. */
export type InspirationErrors = Partial<Record<string, string>>;

/** The note on what to take from an image or site. */
export function NoteField({ about, error }: { about: string; error?: string }) {
  return (
    <Field
      id="wizard-note"
      name="note"
      label={`What do you like about ${about}? (optional)`}
      hint="Say what the AI site creator should take from it, such as the colours or how the photos are cropped."
      maxLength={BRIEF_NOTE_MAX_LENGTH}
      error={error}
    />
  );
}

/** The tags on what to take: colours, mood, type, layout, photo style. */
export function TagsField({ error }: { error?: string }) {
  return (
    <fieldset id="wizard-tags" tabIndex={-1} data-invalid={error ? "" : undefined} className={FIELD_GROUP} aria-describedby={error ? "wizard-tags-error" : "wizard-tags-hint"}>
      <legend className="mb-1 text-sm font-medium">What to take from it (optional)</legend>
      <p id="wizard-tags-hint" className="text-sm text-muted-foreground">
        Tick any that apply.
      </p>
      {error ? (
        <p id="wizard-tags-error" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {INSPIRATION_TAGS.map((tag) => (
          <div key={tag.id} className="flex items-center gap-2">
            <input type="checkbox" id={`wizard-tag-${tag.id}`} name="tags" value={tag.id} className="size-4 accent-primary" />
            <Label htmlFor={`wizard-tag-${tag.id}`}>{tag.label}</Label>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/** "Colours, mood": an image's or site's tags as words. */
export function tagWords(tags: readonly InspirationTag[]) {
  return INSPIRATION_TAGS.filter((t) => tags.includes(t.id))
    .map((t) => t.label)
    .join(", ");
}

/** One added image or site: what it is, its note and tags, and a Remove button. */
export function InspirationItem({ children, note, tags, removeAction, name }: { children: ReactNode; note: string; tags: readonly InspirationTag[]; removeAction: string; name: string }) {
  return (
    <li className="grid gap-3 rounded-md border p-3 sm:grid-cols-[1fr_auto]">
      <div className="grid gap-1">
        {children}
        {note ? <p className="text-sm">{note}</p> : null}
        {tags.length ? <p className="text-sm text-muted-foreground">{`Take: ${tagWords(tags)}`}</p> : null}
      </div>
      <form method="post" action={removeAction}>
        <Button type="submit" variant="outline" size="sm">
          Remove<span className="sr-only">{` ${name}`}</span>
        </Button>
      </form>
    </li>
  );
}
