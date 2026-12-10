import type { Metadata } from "next";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDay, isoSiteDate } from "@/content/dates";
import { getDb } from "@/db/client";
import { listFans } from "@/fans/fan-sign-in";

type Props = { params: Promise<{ workspace: string; artist: string }> };

export const metadata: Metadata = { title: "Fans" };

/** The Artist's Fans, newest first, with their email opt-in and its consent date. For owners and Editors. */
export default async function FansScreen({ params }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const { staff } = await requireStaff(slug);
  const { artist, fans } = await listFans(getDb(), staff, artistId).catch(notFoundOnRefusal);

  return (
    <>
      <PageHeader title={`${artist.name}: Fans`} back={{ href: adminPath(slug), label: "Artists" }}>
        Fans join on any of {artist.name}&apos;s Sites with the Fan club Component, and sign in on all of them with the same email.{" "}
        {fans.length === 1 ? "1 Fan" : `${fans.length} Fans`}.
      </PageHeader>
      {fans.length === 0 ? (
        <p className="text-sm text-muted-foreground">No Fans yet.</p>
      ) : (
        <Table>
          <TableCaption className="sr-only">Fans of {artist.name}, newest first</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Email</TableHead>
              <TableHead scope="col">Joined</TableHead>
              <TableHead scope="col">Email sign-up</TableHead>
              <TableHead scope="col">Last signed in</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fans.map((fan) => (
              <TableRow key={fan.id}>
                <TableCell className="font-medium">{fan.email}</TableCell>
                <TableCell className="whitespace-nowrap">{formatSiteDay(isoSiteDate(fan.createdAt), "short")}</TableCell>
                <TableCell>
                  {fan.newsletterOptIn && fan.newsletterConsentAt
                    ? `Yes, agreed ${formatSiteDay(isoSiteDate(fan.newsletterConsentAt), "short")}`
                    : "No"}
                </TableCell>
                <TableCell className="whitespace-nowrap">{fan.lastSignedInAt ? formatSiteDay(isoSiteDate(fan.lastSignedInAt), "short") : "Never"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
