import { RELEASE_FIELDS, releaseFormValues } from "@/admin/release-form";
import type { ReleaseDraft } from "@/db/schema";
import type { MediaPickerOptions } from "../media-summary";
import { SettingsFields } from "./settings-fields";
import { TrackListEditor } from "./track-list-editor";

type Props = {
  draft: ReleaseDraft | null;
  /** What was wrong with the last attempt, from the address. */
  problems: { field: string; message: string }[];
  media: MediaPickerOptions;
};

/** Every field of the Release form, for adding and editing alike, in titled groups. */
export function ReleaseFormFields({ draft, problems, media }: Props) {
  const values = releaseFormValues(draft);
  return (
    <>
      <SettingsFields idPrefix="release" fields={RELEASE_FIELDS.about} values={values} problems={problems} media={media} />
      <TrackListEditor idPrefix="release" tracks={draft?.tracks ?? []} media={media} error={problems.find((p) => p.field === "tracks")?.message} />
      <fieldset className="grid gap-4">
        <legend className="mb-1 text-base font-semibold">Listen and buy</legend>
        <SettingsFields idPrefix="release" fields={RELEASE_FIELDS.links} values={values} problems={problems} />
      </fieldset>
      <fieldset className="grid gap-4">
        <legend className="mb-1 text-base font-semibold">Story and credits</legend>
        <SettingsFields idPrefix="release" fields={RELEASE_FIELDS.more} values={values} problems={problems} media={media} />
      </fieldset>
    </>
  );
}
