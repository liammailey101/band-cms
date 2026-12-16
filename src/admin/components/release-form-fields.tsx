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

/** The fields an edit screen shows in its Publishing panel (ReleasePanelFields) rather than with the rest. */
const PANEL: ReadonlySet<string> = new Set(["artwork", "slug"]);

/**
 * The Release form's fields, for adding and editing alike, in titled groups. With `panelApart`, all but
 * the Publishing panel's (artwork and URL name), which ReleasePanelFields shows.
 */
export function ReleaseFormFields({ draft, problems, media, panelApart = false }: Props & { panelApart?: boolean }) {
  const values = releaseFormValues(draft);
  const fields = (group: keyof typeof RELEASE_FIELDS) => (panelApart ? RELEASE_FIELDS[group].filter((field) => !PANEL.has(field.name)) : RELEASE_FIELDS[group]);
  return (
    <>
      <SettingsFields idPrefix="release" fields={fields("about")} values={values} problems={problems} media={media} />
      <TrackListEditor idPrefix="release" tracks={draft?.tracks ?? []} media={media} error={problems.find((p) => p.field === "tracks")?.message} />
      <fieldset className="grid gap-4">
        <legend className="mb-1 text-base font-semibold">Listen and buy</legend>
        <SettingsFields idPrefix="release" fields={fields("links")} values={values} problems={problems} />
      </fieldset>
      <fieldset className="grid gap-4">
        <legend className="mb-1 text-base font-semibold">Story and credits</legend>
        <SettingsFields idPrefix="release" fields={fields("more")} values={values} problems={problems} media={media} />
      </fieldset>
    </>
  );
}

/** The Release fields in an edit screen's Publishing panel: artwork and URL name. */
export function ReleasePanelFields({ draft, problems, media }: Props) {
  const fields = Object.values(RELEASE_FIELDS)
    .flat()
    .filter((field) => PANEL.has(field.name));
  return <SettingsFields idPrefix="release" fields={fields} values={releaseFormValues(draft)} problems={problems} media={media} />;
}
