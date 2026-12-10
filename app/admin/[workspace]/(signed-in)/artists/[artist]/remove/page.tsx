import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { findArtist } from "@/admin/artists";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireOwner } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string }> };

export const metadata: Metadata = { title: "Remove Artist" };

/** Confirm before an Artist, its Sites and everything on them are removed for good. */
export default async function RemoveArtistPage({ params }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const { workspace } = await requireOwner(slug);
  const artist = await findArtist(getDb(), workspace.id, artistId);
  if (!artist) notFound();
  const base = adminPath(slug, `/artists/${artist.id}`);

  return (
    <>
      <PageHeader title={`Remove ${artist.name}?`} back={{ href: base, label: artist.name }}>
        {artist.sites.length > 0
          ? `This removes ${artist.name} and takes ${
              artist.sites.length === 1 ? "its Site" : `all ${artist.sites.length} of its Sites`
            } offline for good: ${artist.sites.map((s) => s.name).join(", ")}. It cannot be undone.`
          : `This removes ${artist.name} for good. It cannot be undone.`}
      </PageHeader>
      <form method="post" action={`${base}/remove/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">{`Remove ${artist.name}`}</Button>
        <Button asChild variant="outline">
          <Link href={base}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
