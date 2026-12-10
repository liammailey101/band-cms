import type { Metadata } from "next";
import Link from "next/link";
import { listArtistsWithSites } from "@/admin/artists";
import { adminPath, requireOwner } from "@/admin/request-context";
import { RoleFields } from "@/admin/role-fields";
import { listStaff } from "@/admin/staff";
import { workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ error?: string; invited?: string }>;
};

export const metadata: Metadata = { title: "Staff" };

const ROLE_LABEL = { designer: "Designer", editor: "Editor" } as const;

/** Everyone in the Workspace and their roles; invite someone new. Workspace owners only. */
export default async function StaffPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const { error: errorCode, invited } = await searchParams;
  const error = workspaceErrorMessage(errorCode);
  const { workspace } = await requireOwner(slug);
  const [people, artists] = await Promise.all([
    listStaff(getDb(), workspace.id),
    listArtistsWithSites(getDb(), workspace.id),
  ]);

  return (
    <>
      <p>
        <Link href={adminPath(slug)}>{`← ${workspace.name}`}</Link>
      </p>
      <h1>Staff</h1>
      {invited ? <p role="status">Invitation sent. The link in it works for 7 days.</p> : null}
      <ul>
        {people.map((person) => (
          <li key={person.id}>
            {person.isOwner ? (
              `${person.name} (${person.email}): Workspace owner`
            ) : (
              <>
                <Link href={adminPath(slug, `/staff/${person.id}`)}>{person.name}</Link>
                {` (${person.email}): `}
                {person.roles.length > 0
                  ? person.roles.map((r) => `${ROLE_LABEL[r.role]} of ${r.artistName}`).join(", ")
                  : "no Artists yet"}
              </>
            )}
          </li>
        ))}
      </ul>

      <form method="post" action={adminPath(slug, "/staff/invite")}>
        <h2>Invite someone</h2>
        {error ? <p role="alert">{error}</p> : null}
        <p>
          <label>
            Email address <input type="email" name="email" required />
          </label>
        </p>
        <p>
          <label>
            Name <input name="name" maxLength={200} />
          </label>
        </p>
        <RoleFields artists={artists} />
        <button type="submit">Send invitation</button>
      </form>
    </>
  );
}
