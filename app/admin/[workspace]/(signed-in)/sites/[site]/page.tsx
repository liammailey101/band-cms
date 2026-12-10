import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { PageStatusBadge } from "@/admin/components/page-status-badge";
import { SectionCard } from "@/admin/components/section-card";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { WorkspaceError, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { listSitePages, siteForDesign } from "@/page-builder/page-builder";
import { platformDomain } from "@/routing/platform-domain";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Pages" };

/** A Site's Pages, and a form to create one. Designers of the Site's Artist and owners only. */
export default async function SitePagesScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const error = workspaceErrorMessage((await searchParams).error);
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const site = await siteForDesign(db, staff, siteId).catch(notFoundOnRefusal);
  const pages = await listSitePages(db, staff, siteId);
  const address = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());

  return (
    <>
      <PageHeader title={`${site.name}: Pages`} back={{ href: adminPath(slug), label: "Artists" }}>
        {`${site.artistName} · `}
        <a href={address} className="underline underline-offset-4">
          {address}
        </a>
      </PageHeader>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Page</TableHead>
            <TableHead scope="col">Address</TableHead>
            <TableHead scope="col">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pages.map((page) => (
            <TableRow key={page.id}>
              <TableCell className="font-medium">
                <Link href={adminPath(slug, `/pages/${page.id}`)} className="underline underline-offset-4">
                  {page.title}
                </Link>
              </TableCell>
              <TableCell>{page.path}</TableCell>
              <TableCell>
                <PageStatusBadge status={page.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <SectionCard title="Create a Page" className="mt-10 max-w-xl">
        <form method="post" action={adminPath(slug, `/sites/${site.id}/pages`)} className="grid gap-4">
          <FormError message={error} />
          <Field id="page-title" label="Title" name="title" required maxLength={200} />
          <Field
            id="page-slug"
            label="Address"
            name="slug"
            required
            maxLength={200}
            hint="Lower-case letters, numbers and hyphens, such as tour or news/archive."
          />
          <Button type="submit" className="justify-self-start">
            Create Page
          </Button>
        </form>
      </SectionCard>
    </>
  );
}

/** Someone who may not design this Site sees not-found, whatever the reason. */
function notFoundOnRefusal(error: unknown): never {
  if (error instanceof WorkspaceError) notFound();
  throw error;
}
