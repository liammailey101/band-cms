import { RELEASE_FIELDS, releaseFormValues } from "@/admin/release-form";
import type { ReleaseDraft } from "@/db/schema";
import { SettingsFields, type MediaOption } from "./settings-fields";
import { TrackListEditor } from "./track-list-editor";

type Props = {
  draft: ReleaseDraft | null;
  /** The refused field and why, from the address. */
  invalid: { field: string; message: string } | null;
  media: { options: MediaOption[]; thumbnail: (id: string) => string | null };
};

/** Every field of the Release form, for adding and editing alike, in titled groups. */
export function ReleaseFormFields({ draft, invalid, media }: Props) {
  const values = releaseFormValues(draft);
  return (
    <>
      <SettingsFields idPrefix="release" fields={RELEASE_FIELDS.about} values={values} invalid={invalid} media={media} />
      <TrackListEditor idPrefix="release" tracks={draft?.tracks ?? []} error={invalid?.field === "tracks" ? invalid.message : undefined} />
      <fieldset className="grid gap-4">
        <legend className="mb-1 text-base font-semibold">Listen and buy</legend>
        <SettingsFields idPrefix="release" fields={RELEASE_FIELDS.links} values={values} invalid={invalid} />
      </fieldset>
      <fieldset className="grid gap-4">
        <legend className="mb-1 text-base font-semibold">Story and credits</legend>
        <SettingsFields idPrefix="release" fields={RELEASE_FIELDS.more} values={values} invalid={invalid} />
      </fieldset>
    </>
  );
}
