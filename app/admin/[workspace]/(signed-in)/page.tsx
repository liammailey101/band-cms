import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { listArtistsWithSites } from "@/admin/artists";
import { listVisibleArtists, ROLE_NAMES } from "@/admin/permissions";
import { workspaceErrorMessage } from "@/admin/workspace-error";
import { SiteList } from "@/admin/site-list";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Admin" };

/**
 * Admin home for one Workspace. Owners see every Artist; other Staff see only
 * the Artists they hold a role on.
 */
export default async function AdminHome({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const error = workspaceErrorMessage((await searchParams).error);
  const { staff, workspace } = await requireStaff(slug);
  const all = await listArtistsWithSites(getDb(), workspace.id);
  // Owners see every Artist; everyone else only those they hold a role on.
  const roleOn = staff.isOwner
    ? null
    : new Map((await listVisibleArtists(getDb(), staff)).map((a) => [a.id, a.role]));
  const artists = roleOn ? all.filter((a) => roleOn.has(a.id)) : all;
  const origin = adminOrigin(await headers());

  return (
    <>
      <h1>{workspace.name}</h1>
      <p>{`Signed in as ${staff.email}`}</p>
      {staff.isOwner ? (
        <p>
          <Link href={adminPath(slug, "/staff")}>Staff and roles</Link>
        </p>
      ) : null}
      <h2>Artists</h2>
      {artists.length > 0 ? (
        <ul>
          {artists.map((artist) => (
            <li key={artist.id}>
              {staff.isOwner ? (
                <Link href={adminPath(slug, `/artists/${artist.id}`)}>{artist.name}</Link>
              ) : (
                `${artist.name} (${ROLE_NAMES[roleOn!.get(artist.id)!]})`
              )}
              {artist.sites.length > 0 ? <SiteList adminOrigin={origin} sites={artist.sites} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>{staff.isOwner ? "No Artists yet." : "You have no roles on any Artist yet."}</p>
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
