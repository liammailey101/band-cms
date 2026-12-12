import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { needsAltText, type MediaItem } from "@/media/media";
import { needsTags } from "@/media/tag-names";
import { Field } from "./field";
import { TagField, type KnownTag } from "./tag-field";

type Props = {
  action: string;
  item: MediaItem;
  /** The item's tags now. */
  tags: readonly string[];
  known: readonly KnownTag[];
  /** The refusal's message for a field, if the last save was refused because of it. */
  errorOn: (field: string) => string | null;
  similar: { name: string; tag: string } | null;
  /** Where to come back to after saving, as list settings (`?q=…&item=…`); the item's own page when left out. */
  back?: string;
};

/** A media item's details: title, tags, and for images alt text, decorative, caption and credit. On the item's page and in the library's side panel. */
export function MediaDetailsForm({ action, item, tags, known, errorOn, similar, back }: Props) {
  return (
    <form method="post" action={action} className="grid gap-4">
      {back !== undefined ? <input type="hidden" name="back" value={back} /> : null}
      <Field id="media-title" label="Title" name="title" required maxLength={200} defaultValue={item.title} error={errorOn("title")} />
      <TagField
        id="media-tags"
        label={needsTags(item.kind) ? "Tags" : "Tags (optional)"}
        hint="Words to find it by, such as live, 1979 or press. Photos and videos need at least one."
        initial={tags}
        known={known}
        error={errorOn("tags")}
        similar={similar}
      />
      {item.kind === "image" ? (
        <>
          <div className="grid gap-2">
            <Label htmlFor="media-altText">Alt text</Label>
            <Textarea
              id="media-altText"
              name="altText"
              rows={3}
              maxLength={500}
              defaultValue={item.altText ?? ""}
              aria-describedby={["media-altText-hint", errorOn("altText") ? "media-altText-error" : ""].filter(Boolean).join(" ")}
              aria-invalid={errorOn("altText") ? true : undefined}
              autoFocus={!!errorOn("altText")}
            />
            <p id="media-altText-hint" className="text-sm text-muted-foreground">
              Say what the image shows, for people who can&apos;t see it, such as &quot;The band on stage at the Ulster Hall&quot;.
              {needsAltText(item) ? " This image has none yet." : ""}
            </p>
            {errorOn("altText") ? (
              <p id="media-altText-error" className="text-sm font-medium text-destructive">
                {errorOn("altText")}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <input id="media-decorative" name="decorative" type="checkbox" defaultChecked={item.decorative} className="size-4 accent-primary" />
            <Label htmlFor="media-decorative">Decorative only: screen readers skip it</Label>
          </div>
          <Field
            id="media-caption"
            label="Caption"
            name="caption"
            maxLength={300}
            defaultValue={item.caption}
            error={errorOn("caption")}
            hint="Optional. Shown under the image where a Component shows captions, such as Press photos."
          />
          <Field
            id="media-credit"
            label="Credit"
            name="credit"
            maxLength={200}
            defaultValue={item.credit}
            error={errorOn("credit")}
            hint="Optional. Who took it, such as Sam Lee. Shown as Photo: Sam Lee where a Component shows credits."
          />
        </>
      ) : null}
      <Button type="submit" variant="secondary" className="justify-self-start">
        Save details
      </Button>
    </form>
  );
}
