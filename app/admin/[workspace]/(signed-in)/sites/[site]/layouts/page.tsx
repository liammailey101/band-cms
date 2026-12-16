import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Fragment } from "react";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { NeedsAttentionBadge } from "@/admin/components/needs-attention";
import { PageStatusBadge } from "@/admin/components/page-status-badge";
import { SectionCard } from "@/admin/components/section-card";
import { SitePagesHeader } from "@/admin/components/site-pages-header";
import { CONTENT_TYPES } from "@/admin/content-types";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import type { ContentType } from "@/db/schema";
import { listSitePages, pagesNeedingAttention, siteForDesign, TAGGED_DETAIL_TYPES } from "@/page-builder/page-builder";
import { platformDomain } from "@/routing/platform-domain";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Pages: Frame and layouts", await searchParams) };
}

/** The kinds of Content, in the order their Detail layouts are listed. */
const LAYOUT_ORDER = Object.keys(CONTENT_TYPES) as ContentType[];

/**
 * The Frame and layouts tab of a Site's Pages screen: the Site frame, and a Detail layout for each kind of
 * Content in a fixed order, missing ones offered to create, tag layouts under their main one.
 * Designers of the Site's Artist and owners only.
 */
export default async function SiteLayoutsScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const problems = problemsFromQuery(await searchParams);
  // Only News posts have tag layouts, so a refused tag is the News one.
  const summarised = problems.map((p) => (p.field === "tag" ? { ...p, id: "layout-tag-news" } : p));
  const tagError = problems.find((p) => p.field === "tag")?.message ?? null;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const site = await siteForDesign(db, staff, siteId).catch(notFoundOnRefusal);
  const { items: all } = await listSitePages(db, staff, siteId, { only: "frame-and-layouts" });
  const attention = await pagesNeedingAttention(
    db,
    staff,
    siteId,
    all.map((page) => page.id),
  );
  const attentionBadge = (id: string) => (attention.has(id) ? <NeedsAttentionBadge /> : null);
  const frame = all.find((page) => page.isFrame);
  const layouts = LAYOUT_ORDER.map((type) => ({
    type,
    page: all.find((page) => page.detailOf === type && !page.detailTag),
    tagged: all.filter((page) => page.detailOf === type && page.detailTag),
  }));
  const address = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());
  const createAction = adminPath(slug, `/sites/${site.id}/detail-layouts`);

  return (
    <>
      <SitePagesHeader slug={slug} site={site} address={address} tab="layouts" />
      <FormChecks idPrefix="page" problems={summarised}>
        <SectionCard title="Site frame" className="max-w-3xl">
          <p className="text-sm text-muted-foreground">
            The header, announcement bar and footer shown around every Page. Built from Components and published like a Page.
          </p>
          <form method="post" action={adminPath(slug, `/sites/${site.id}/frame`)} className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="secondary">
              {frame ? "Edit the Site frame" : "Create the Site frame"}
            </Button>
            {frame ? <PageStatusBadge status={frame.status} /> : null}
            {frame ? attentionBadge(frame.id) : null}
          </form>
        </SectionCard>

        <section aria-labelledby="layouts-title" className="mt-10 grid gap-3">
          <h2 id="layouts-title" className="text-base font-semibold">
            Detail layouts
          </h2>
          <p className="max-w-3xl text-sm text-muted-foreground">
            One Page design shows every item of a kind of Content, filled with that item, at the address its URL pattern gives.
          </p>
          <Table data-cards="">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Layout</TableHead>
                <TableHead scope="col">URL pattern</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col">
                  <span className="sr-only">Action</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {layouts.map(({ type, page, tagged }) => (
                <Fragment key={type}>
                  <TableRow>
                    <TableCell data-card="title" className="font-medium">
                      {page ? (
                        <Link href={adminPath(slug, `/pages/${page.id}`)} className="underline underline-offset-4">
                          {CONTENT_TYPES[type].layout}
                        </Link>
                      ) : (
                        CONTENT_TYPES[type].layout
                      )}
                    </TableCell>
                    <TableCell data-label="URL pattern">{page ? page.path : "None yet"}</TableCell>
                    <TableCell data-card="status">
                      <span className="flex flex-wrap gap-2">
                        {page ? <PageStatusBadge status={page.status} /> : <Badge variant="muted">Not created</Badge>}
                        {page ? attentionBadge(page.id) : null}
                      </span>
                    </TableCell>
                    <TableCell>
                      {page ? null : (
                        <form method="post" action={createAction}>
                          <input type="hidden" name="contentType" value={type} />
                          <Button type="submit" variant="secondary" size="sm">
                            Create<span className="sr-only">{` the ${CONTENT_TYPES[type].layout}`}</span>
                          </Button>
                        </form>
                      )}
                    </TableCell>
                  </TableRow>
                  {tagged.map((layout) => (
                    <TableRow key={layout.id}>
                      <TableCell data-card="title" className="pl-8">
                        <Link href={adminPath(slug, `/pages/${layout.id}`)} className="underline underline-offset-4">
                          {`${CONTENT_TYPES[type].layout}: ${layout.detailTag}`}
                        </Link>
                      </TableCell>
                      <TableCell data-label="URL pattern">{layout.path}</TableCell>
                      <TableCell data-card="status">
                        <span className="flex flex-wrap gap-2">
                          <PageStatusBadge status={layout.status} />
                          {attentionBadge(layout.id)}
                        </span>
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  ))}
                  {page && TAGGED_DETAIL_TYPES.includes(type) ? (
                    <TableRow>
                      <TableCell colSpan={4} className="pl-8">
                        <details open={tagError !== null} className="group">
                          <summary className="cursor-pointer text-sm font-medium underline-offset-4 hover:underline">{`Add a tag layout for ${CONTENT_TYPES[type].items}`}</summary>
                          <form method="post" action={createAction} className="mt-3 grid max-w-xl gap-2">
                            <input type="hidden" name="contentType" value={type} />
                            <Field
                              id={`layout-tag-${type}`}
                              label={`A layout for ${CONTENT_TYPES[type].items} with one tag`}
                              name="tag"
                              required
                              maxLength={40}
                              summarised
                              hint="Posts with that tag get their own address and design, such as live reviews under Tour dates. They show there instead of the main layout."
                              error={tagError}
                            />
                            <Button type="submit" variant="secondary" className="justify-self-start">
                              Create the tag layout
                            </Button>
                          </form>
                        </details>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </section>
      </FormChecks>
    </>
  );
}
