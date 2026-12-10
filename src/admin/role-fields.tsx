import type { ArtistRole } from "../db/schema";
import { ROLE_NAMES } from "./permissions";
import { ROLE_FIELD_PREFIX } from "./staff";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

type Props = {
  artists: { id: string; name: string }[];
  current?: { artistId: string; role: ArtistRole }[];
};

/** One role choice per Artist (none, Designer or Editor), posted as `role:<artistId>`. */
export function RoleFields({ artists, current = [] }: Props) {
  if (artists.length === 0) return <p className="text-sm text-muted-foreground">Add an Artist first to give roles on it.</p>;
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2 text-sm font-medium">Role on each Artist</legend>
      {artists.map((artist) => {
        const id = `${ROLE_FIELD_PREFIX}${artist.id}`;
        return (
          <div key={artist.id} className="grid grid-cols-[1fr_auto] items-center gap-4">
            <label htmlFor={id} className="text-sm">
              {artist.name}
            </label>
            <NativeSelect
              id={id}
              name={id}
              defaultValue={current.find((r) => r.artistId === artist.id)?.role ?? ""}
            >
              <NativeSelectOption value="">No access</NativeSelectOption>
              <NativeSelectOption value="designer">{`${ROLE_NAMES.designer} (Pages and Theme)`}</NativeSelectOption>
              <NativeSelectOption value="editor">{`${ROLE_NAMES.editor} (Content)`}</NativeSelectOption>
            </NativeSelect>
          </div>
        );
      })}
    </fieldset>
  );
}
