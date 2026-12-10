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
    <fieldset className="grid gap-3">
      <legend className="mb-2 text-sm font-medium">Role on each Artist</legend>
      {artists.map((artist) => {
        const id = `${ROLE_FIELD_PREFIX}${artist.id}`;
        const role = current.find((r) => r.artistId === artist.id)?.role ?? "";
        return (
          <div key={artist.id} className="grid grid-cols-[1fr_auto] items-center gap-4">
            <label htmlFor={id} className="text-sm">
              {artist.name}
            </label>
            <NativeSelect
              id={id}
              name={id}
              defaultValue={role}
            >
              <NativeSelectOption value="">No access</NativeSelectOption>
              <NativeSelectOption value="designer">{`${ROLE_NAMES.designer} (Pages and Theme)`}</NativeSelectOption>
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
