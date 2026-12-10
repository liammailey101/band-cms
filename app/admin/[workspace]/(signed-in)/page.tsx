import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { listArtistsWithSites, workspaceErrorMessage } from "@/admin/artists";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Admin" };

/** Admin home for one Workspace: only that Workspace's Artists are ever shown. */
export default async function AdminHome({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const error = workspaceErrorMessage((await searchParams).error);
  const { staff, workspace } = await requireStaff(slug);
  const artists = await listArtistsWithSites(getDb(), workspace.id);
  const origin = adminOrigin(await headers());

  return (
    <>
      <h1>{workspace.name}</h1>
      <p>{`Signed in as ${staff.email}`}</p>
      <h2>Artists</h2>
      {artists.length > 0 ? (
        <ul>
          {artists.map((artist) => (
            <li key={artist.id}>
              {staff.isOwner ? (
                <Link href={adminPath(slug, `/artists/${artist.id}`)}>{artist.name}</Link>
              ) : (
                artist.name
              )}
              {artist.sites.length > 0 ? (
                <ul>
                  {artist.sites.map((site) => (
                    <li key={site.id}>
                      {`${site.name}: `}
                      <a href={siteAddress(origin, site.subdomain)}>{site.subdomain}</a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>No Artists yet.</p>
      )}
      {staff.isOwner ? (
        <form method="post" action={adminPath(slug, "/artists")}>
          <h3>Add an Artist</h3>
          {error ? <p role="alert">{error}</p> : null}
          <label>
            Name <input name="name" required maxLength={200} />
          </label>{" "}
          <button type="submit">Add Artist</button>
        </form>
      ) : null}
      <form method="post" action={adminPath(slug, "/sign-out")}>
        <button type="submit">Sign out</button>
      </form>
    </>
  );
}
