import type { ArtistRole } from "../db/schema";
import { ROLE_NAMES } from "./permissions";
import { ROLE_FIELD_PREFIX } from "./staff";

type Props = {
  artists: { id: string; name: string }[];
  current?: { artistId: string; role: ArtistRole }[];
};

/** One role choice per Artist (none, Designer or Editor), posted as `role:<artistId>`. */
export function RoleFields({ artists, current = [] }: Props) {
  if (artists.length === 0) return <p>Add an Artist first to give roles on it.</p>;
  return (
    <table>
      <tbody>
        {artists.map((artist) => (
          <tr key={artist.id}>
            <th scope="row">{artist.name}</th>
            <td>
              <select
                name={`${ROLE_FIELD_PREFIX}${artist.id}`}
                aria-label={`Role on ${artist.name}`}
                defaultValue={current.find((r) => r.artistId === artist.id)?.role ?? ""}
              >
                <option value="">No access</option>
                <option value="designer">{`${ROLE_NAMES.designer} (Pages and Theme)`}</option>
                <option value="editor">{`${ROLE_NAMES.editor} (Content)`}</option>
              </select>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
