import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { formatSiteDay } from "@/content/dates";
import { getDb } from "@/db/client";
import { listPresaleCodes } from "@/fans/presale-codes";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ deleted?: string }>;
};

export const metadata: Metadata = { title: "Presale codes" };

/** The Artist's presale codes, newest first. For owners and Editors of the Artist. */
export default async function PresaleCodesScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const codes = await listPresaleCodes(db, staff, artist.id);
  const base = adminPath(slug, `/artists/${artist.id}/presale-codes`);

  return (
    <>
      <PageHeader title={`${artist.name}: Presale codes`} back={{ href: adminPath(slug), label: "Artists" }}>
        Only Fans signed in to {artist.name}&apos;s fan club see these, on any Site with the Presale codes Component, as soon as you save.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Presale code deleted.</Notice> : null}
      <Button asChild className="mb-6">
        <Link href={`${base}/new`}>Add a presale code</Link>
      </Button>
      {codes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No presale codes yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">What it&apos;s for</TableHead>
              <TableHead scope="col">Code</TableHead>
              <TableHead scope="col">Last day shown</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {codes.map((code) => (
              <TableRow key={code.id}>
                <TableCell className="font-medium">
                  <Link href={`${base}/${code.id}`} className="underline underline-offset-4">
                    {code.title}
                  </Link>
                </TableCell>
                <TableCell className="font-mono">{code.code}</TableCell>
                <TableCell className="whitespace-nowrap">{code.showUntil ? formatSiteDay(code.showUntil, "short") : "Until deleted"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
