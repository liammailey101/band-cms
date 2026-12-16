import type { ArtistRole } from "../db/schema";
import { ROLE_NAMES } from "./permissions";
import { ROLE_FIELD_PREFIX } from "./staff";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

type Props = {
  artists: { id: string; name: string; contributorsEnabled: boolean }[];
  current?: { artistId: string; role: ArtistRole }[];
};

/** One role choice per Artist (none, Designer, Editor, or Artist contributor where the Artist allows them), posted as `role:<artistId>`. */
export function RoleFields({ artists, current = [] }: Props) {
  if (artists.length === 0) return <p className="text-sm text-muted-foreground">Add an Artist first to give roles on it.</p>;
  return (
    <fieldset className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
      <legend className="mb-2 text-sm font-medium">Role on each Artist</legend>
      {artists.map((artist) => {
        const id = `${ROLE_FIELD_PREFIX}${artist.id}`;
        const role = current.find((r) => r.artistId === artist.id)?.role ?? "";
        return (
          // One grid for every Artist, so the role boxes line up in a column whatever the names' lengths.
          <div key={artist.id} className="contents">
            <label htmlFor={id} className="text-sm">
              {artist.name}
            </label>
            <NativeSelect
              id={id}
              name={id}
              defaultValue={role}
              className="w-full sm:max-w-md"
            >
              <NativeSelectOption value="">No access</NativeSelectOption>
              <NativeSelectOption value="designer">{`${ROLE_NAMES.designer} (Pages and Look)`}</NativeSelectOption>
              <NativeSelectOption value="editor">{`${ROLE_NAMES.editor} (Content)`}</NativeSelectOption>
              {artist.contributorsEnabled || role === "contributor" ? (
                <NativeSelectOption value="contributor">{artist.contributorsEnabled ? `${ROLE_NAMES.contributor} (from the Artist: Content only)` : `${ROLE_NAMES.contributor} (contributors are off for this Artist)`}</NativeSelectOption>
              ) : null}
            </NativeSelect>
          </div>
        );
      })}
    </fieldset>
  );
}
