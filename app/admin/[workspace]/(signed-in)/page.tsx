import type { Metadata } from "next";
import { adminPath, requireStaff } from "@/admin/request-context";
import { listWorkspaceArtists } from "@/admin/sign-in";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string }> };

export const metadata: Metadata = { title: "Admin" };

/** Admin home for one Workspace: only that Workspace's Artists are ever shown. */
export default async function AdminHome({ params }: Props) {
  const { workspace: slug } = await params;
  const { staff, workspace } = await requireStaff(slug);
  const workspaceArtists = await listWorkspaceArtists(getDb(), workspace.id);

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
