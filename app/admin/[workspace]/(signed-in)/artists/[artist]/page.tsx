import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { findArtist, workspaceErrorMessage } from "@/admin/artists";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireOwner } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Artist" };

/** One Artist: rename it, add Sites, or remove it. Workspace owners only. */
export default async function ArtistPage({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const error = workspaceErrorMessage((await searchParams).error);
  const { workspace } = await requireOwner(slug);
  const artist = await findArtist(getDb(), workspace.id, artistId);
  if (!artist) notFound();
  const origin = adminOrigin(await headers());
  const base = adminPath(slug, `/artists/${artist.id}`);

  return (
    <>
      <p>
        <Link href={adminPath(slug)}>{`← ${workspace.name}`}</Link>
      </p>
      <h1>{artist.name}</h1>
      {error ? <p role="alert">{error}</p> : null}

      <h2>Sites</h2>
      {artist.sites.length > 0 ? (
        <ul>
          {artist.sites.map((site) => (
            <li key={site.id}>
              {`${site.name}: `}
              <a href={siteAddress(origin, site.subdomain)}>{siteAddress(origin, site.subdomain)}</a>
            </li>
          ))}
        </ul>
      ) : (
        <p>No Sites yet.</p>
      )}
      <form method="post" action={`${base}/sites`}>
        <h3>Add a Site</h3>
        <p>
          <label>
            Name <input name="name" required maxLength={200} placeholder="Main site" />
          </label>
        </p>
        <p>
          <label>
            Address <input name="subdomain" required maxLength={63} pattern="[A-Za-z0-9\-]+" />
          </label>
          {`.${platformDomain()}`}
        </p>
        <button type="submit">Add Site</button>
      </form>

      <form method="post" action={`${base}/rename`}>
        <h3>Rename</h3>
        <label>
          Name <input name="name" required maxLength={200} defaultValue={artist.name} />
        </label>{" "}
        <button type="submit">Rename</button>
      </form>

      <h3>Remove</h3>
      <p>
        <Link href={`${base}/remove`}>{`Remove ${artist.name}…`}</Link>
      </p>
    </>
  );
}
