import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { adminPath, requireStaff } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { artists } from "@/db/schema";

type Props = { params: Promise<{ workspace: string }> };

export const metadata: Metadata = { title: "Admin" };

/** Admin home for one Workspace: only that Workspace's Artists are ever shown. */
export default async function AdminHome({ params }: Props) {
  const { workspace: slug } = await params;
  const { staff, workspace } = await requireStaff(slug);
  const workspaceArtists = await getDb()
    .select({ id: artists.id, name: artists.name })
    .from(artists)
    .where(eq(artists.workspaceId, workspace.id))
    .orderBy(asc(artists.name));

  return (
    <>
      <h1>{workspace.name}</h1>
      <p>{`Signed in as ${staff.email}`}</p>
      <h2>Artists</h2>
      {workspaceArtists.length > 0 ? (
        <ul>
          {workspaceArtists.map((a) => (
            <li key={a.id}>{a.name}</li>
          ))}
        </ul>
      ) : (
        <p>No Artists yet.</p>
      )}
      <form method="post" action={adminPath(slug, "/sign-out")}>
        <button type="submit">Sign out</button>
      </form>
    </>
  );
}
