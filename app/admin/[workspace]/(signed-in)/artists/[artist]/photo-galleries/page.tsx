import type { Metadata } from "next";
import Link from "next/link";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDay } from "@/content/dates";
import { galleriesArtist, listPhotoGalleries } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ deleted?: string }>;
};

export const metadata: Metadata = { title: "Photo galleries" };

/** An Artist's Photo galleries, newest first. For Editors of the Artist and owners. */
export default async function PhotoGalleriesScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await galleriesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const found = await listPhotoGalleries(db, staff, artist.id);
  const base = adminPath(slug, `/artists/${artist.id}/photo-galleries`);

  return (
    <>
      <PageHeader title={`${artist.name}: Photo galleries`} back={{ href: adminPath(slug), label: "Artists" }}>
        Photo galleries show on every one of {artist.name}&apos;s Sites that lists them. Their photos come from the media library.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Photo gallery deleted. Its photos are still in the media library.</Notice> : null}
      <div className="mb-6 flex flex-wrap gap-3">
        <Button asChild>
          <Link href={`${base}/new`}>Add a Photo gallery</Link>
        </Button>
        {found.length > 1 && roleAllows(artist.access, "edit-live-content") ? (
          <Button asChild variant="outline">
            <Link href={`${base}/order`}>Set the order</Link>
          </Button>
        ) : null}
      </div>
      {found.length === 0 ? (
        <p className="text-sm text-muted-foreground">No Photo galleries yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Date</TableHead>
              <TableHead scope="col">Title</TableHead>
              <TableHead scope="col">Photos</TableHead>
              <TableHead scope="col">Publishing</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {found.map((gallery) => (
              <TableRow key={gallery.id}>
                <TableCell className="whitespace-nowrap">{formatSiteDay(gallery.date, "short")}</TableCell>
                <TableCell className="font-medium">
                  <Link href={`${base}/${gallery.id}`} className="underline underline-offset-4">
                    {gallery.title}
                  </Link>
                </TableCell>
                <TableCell>{gallery.photoCount}</TableCell>
                <TableCell>
                  <ContentStatusBadge status={gallery.editStatus} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
