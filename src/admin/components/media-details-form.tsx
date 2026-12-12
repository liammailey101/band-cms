import type { SettingsField } from "@/components/definition";
import { Button } from "@/admin/ui/button";
import { needsAltText, type MediaItem } from "@/media/media";
import { needsTags } from "@/media/tag-names";
import type { ShownProblem } from "../forms/problems";
import { FormChecks } from "./form-checks";
import { SettingsFields } from "./settings-fields";
import { TagField, type KnownTag } from "./tag-field";

type Props = {
  action: string;
  item: MediaItem;
  /** The item's tags now. */
  tags: readonly string[];
  known: readonly KnownTag[];
  /** Why the last save was refused, field by field (problemsFromQuery). */
  problems: ShownProblem[];
  similar: { name: string; tag: string } | null;
  /** Where to come back to after saving, as list settings (`?q=…&item=…`); the item's own page when left out. */
  back?: string;
};

const MEDIA_DETAILS_FIELDS: readonly string[] = ["title", "tags", "altText", "decorative", "caption", "credit"];

/** Whether a refusal is this form's, so a screen can tell its problems from those of its other forms (focal point, replace file). */
export const isMediaDetailsProblem = (problem: { field: string }) => MEDIA_DETAILS_FIELDS.includes(problem.field);

const TITLE_FIELD: SettingsField[] = [{ name: "title", label: "Title", kind: "text", check: "name", count: "name" }];

function imageFields(item: MediaItem): SettingsField[] {
  return [
    {
      name: "altText",
      label: "Alt text",
      kind: "textarea",
      check: "altText",
      count: "altText",
      hint: `Say what the image shows, for people who can't see it, such as "The band on stage at the Ulster Hall". Not "photo" or its file name.${needsAltText(item) ? " This image has none yet." : ""}`,
    },
    { name: "decorative", label: "Decorative only: screen readers skip it", kind: "checkbox" },
    { name: "caption", label: "Caption", kind: "textarea", check: "caption", count: "caption", hint: "Optional. Shown under the image where a Component shows captions, such as Press photos." },
    { name: "credit", label: "Credit", kind: "text", check: "credit", count: "credit", hint: "Optional. Who took it, such as Sam Lee. Shown as Photo: Sam Lee where a Component shows credits." },
  ];
}

/** A media item's details: title, tags, and for images alt text, decorative, caption and credit. On the item's page and in the library's side panel. */
export function MediaDetailsForm({ action, item, tags, known, problems, similar, back }: Props) {
  const values = { title: item.title, altText: item.altText ?? "", decorative: item.decorative ? "on" : "", caption: item.caption, credit: item.credit };
  const detailsProblems = problems.filter(isMediaDetailsProblem);
  return (
    <FormChecks idPrefix="media" problems={detailsProblems}>
      <form method="post" action={action} noValidate className="grid gap-4">
        {back !== undefined ? <input type="hidden" name="back" value={back} /> : null}
        <SettingsFields idPrefix="media" fields={TITLE_FIELD} values={values} problems={detailsProblems} />
        <TagField
          id="media-tags"
          label={needsTags(item.kind) ? "Tags" : "Tags (optional)"}
          hint="Words to find it by, such as live, 1979 or press. Photos and videos need at least one."
          initial={tags}
          known={known}
          error={detailsProblems.find((p) => p.field === "tags")?.message ?? null}
          similar={similar}
        />
        {item.kind === "image" ? <SettingsFields idPrefix="media" fields={imageFields(item)} values={values} problems={detailsProblems} /> : null}
        <Button type="submit" variant="secondary" className="justify-self-start">
          Save details
        </Button>
      </form>
    </FormChecks>
  );
}
