import type { Metadata } from "next";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { headers } from "next/headers";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { PageStatusBadge } from "@/admin/components/page-status-badge";
import { Badge } from "@/admin/ui/badge";
import { formatSiteDateTime } from "@/content/dates";
import { bookedTakeovers } from "@/sites/home-takeover";
import { SectionCard } from "@/admin/components/section-card";
import { siteAddress } from "@/admin/paths";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { CONTENT_TYPES } from "@/admin/content-types";
import { getDb } from "@/db/client";
import { contentType } from "@/db/schema";
import { listSitePages, pagesNeedingAttention, TAGGED_DETAIL_TYPES, siteForDesign } from "@/page-builder/page-builder";
import { NeedsAttentionBadge } from "@/admin/components/needs-attention";
import { platformDomain } from "@/routing/platform-domain";
import { mainSiteOf } from "@/sites/main-site";
import { Notice } from "@/admin/components/notice";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Pages", await searchParams) };
}

/** A Site's Pages, and a form to create one. Designers of the Site's Artist and owners only. */
export default async function SitePagesScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const errorOn = (name: string) => problems.find((p) => p.field === name)?.message ?? null;
  // Only News posts have tag layouts, so a refused tag is the News one.
  const summarised = problems.map((p) => (p.field === "tag" ? { ...p, id: "layout-tag-news" } : p));
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const site = await siteForDesign(db, staff, siteId).catch(notFoundOnRefusal);
  const filter = readListFilter(LIST_FILTERS.pages, query);
  const [pages, { items: all }] = await Promise.all([
    pageRequestFor(db, staff.id, "pages", query).then((page) => listSitePages(db, staff, siteId, { only: "pages", filter, page })),
    listSitePages(db, staff, siteId, { only: "frame-and-layouts" }),
  ]);
  const frame = all.find((page) => page.isFrame);
  const [attention, takeovers] = await Promise.all([
    pagesNeedingAttention(db, staff, siteId, [...pages.items, ...all].map((page) => page.id)),
    bookedTakeovers(db, siteId, new Date()),
  ]);
  const takeoverBadge = (id: string) => {
    const booked = takeovers.find((t) => t.pageId === id);
    return booked ? <Badge variant="muted">{`Home takeover from ${formatSiteDateTime(booked.startsAt)}`}</Badge> : null;
  };
  const attentionBadge = (id: string) => (attention.has(id) ? <NeedsAttentionBadge /> : null);
  const layouts = contentType.enumValues.map((type) => ({
    type,
    page: all.find((page) => page.detailOf === type && !page.detailTag),
    tagged: all.filter((page) => page.detailOf === type && page.detailTag),
  }));
  const address = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());
  const mainSite = await mainSiteOf(db, site.artistId);
  const isMain = mainSite?.id === site.id;

  return (
    <>
      <PageHeader title={`${site.name}: Pages`} back={{ href: adminPath(slug), label: "Artists" }}>
        {`${site.artistName} · `}
        <a href={address} className="underline underline-offset-4">
          {address}
        </a>
        {" · "}
        <Link href={adminPath(slug, `/sites/${site.id}/theme`)} className="underline underline-offset-4">
          Theme
        </Link>
        {" · "}
        <Link href={adminPath(slug, `/sites/${site.id}/design`)} className="underline underline-offset-4">
          Design with AI
        </Link>
      </PageHeader>
      <FilterBar workspace={slug} path={`/sites/${site.id}`} id="pages" spec={LIST_FILTERS.pages} filter={filter} total={pages.total} noun={["Page", "Pages"]} />
      <FormChecks idPrefix="page" problems={summarised}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Page</TableHead>
              <TableHead scope="col">Address</TableHead>
              <TableHead scope="col">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.items.map((page) => (
              <TableRow key={page.id}>
                <TableCell className="font-medium">
                  <Link href={adminPath(slug, `/pages/${page.id}`)} className="underline underline-offset-4">
                    {page.title}
                  </Link>
                </TableCell>
                <TableCell>{page.path}</TableCell>
                <TableCell>
                  <span className="flex flex-wrap gap-2">
                    <PageStatusBadge status={page.status} />
                    {attentionBadge(page.id)}
                    {takeoverBadge(page.id)}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {pages.total === 0 && isFiltered(filter) ? <p className="mt-4 text-muted-foreground">No Pages match these filters.</p> : null}
        <ListPager workspace={slug} path={`/sites/${site.id}`} query={filter} list="pages" paged={pages} noun={["Page", "Pages"]} />

        <SectionCard title="Main Site" className="mt-10 max-w-xl">
          {query.main ? <Notice>{`${site.name} is now ${site.artistName}'s Main Site.`}</Notice> : null}
          <p className="text-sm text-muted-foreground">
            {isMain
              ? `This is ${site.artistName}'s Main Site. Social posts link to items here unless a post says otherwise.`
              : `${site.artistName}'s Main Site is ${mainSite?.name ?? "another Site"}. Social posts link to items there unless a post says otherwise.`}
          </p>
          {isMain ? null : (
            <form method="post" action={adminPath(slug, `/sites/${site.id}/main`)}>
              <Button type="submit" variant="secondary">
                Make this the Main Site
              </Button>
            </form>
          )}
        </SectionCard>

        <SectionCard title="Site frame" className="mt-10 max-w-xl">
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

        <SectionCard title="Detail layouts" className="mt-10 max-w-xl">
          <p className="text-sm text-muted-foreground">
            One Page design shows every item of a kind of Content, filled with that item, at the address its URL pattern gives.
          </p>
          <ul className="grid gap-3">
            {layouts.map(({ type, page, tagged }) => (
              <li key={type} className="grid gap-2">
                {page ? (
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={adminPath(slug, `/pages/${page.id}`)} className="font-medium underline underline-offset-4">
                      {CONTENT_TYPES[type].layout}
                    </Link>
                    <span className="text-sm">{page.path}</span>
                    <PageStatusBadge status={page.status} />
                    {attentionBadge(page.id)}
                  </p>
                ) : (
                  <form method="post" action={adminPath(slug, `/sites/${site.id}/detail-layouts`)}>
                    <input type="hidden" name="contentType" value={type} />
                    <Button type="submit" variant="secondary">
                      {`Create the ${CONTENT_TYPES[type].layout}`}
                    </Button>
                  </form>
                )}
                {tagged.map((layout) => (
                  <p key={layout.id} className="flex flex-wrap items-center gap-2 pl-4">
                    <Link href={adminPath(slug, `/pages/${layout.id}`)} className="font-medium underline underline-offset-4">
                      {`${CONTENT_TYPES[type].layout}: ${layout.detailTag}`}
                    </Link>
                    <span className="text-sm">{layout.path}</span>
                    <PageStatusBadge status={layout.status} />
                    {attentionBadge(layout.id)}
                  </p>
                ))}
                {TAGGED_DETAIL_TYPES.includes(type) ? (
                  <form method="post" action={adminPath(slug, `/sites/${site.id}/detail-layouts`)} className="grid gap-2 pl-4">
                    <input type="hidden" name="contentType" value={type} />
                    <Field
                      id={`layout-tag-${type}`}
                      label={`A layout for ${CONTENT_TYPES[type].items} with one tag`}
                      name="tag"
                      required
                      maxLength={40}
                      summarised
                      hint="Posts with that tag get their own address and design, such as live reviews under Tour dates. They show there instead of the main layout."
                      error={errorOn("tag")}
                    />
                    <Button type="submit" variant="secondary" className="justify-self-start">
                      Create the tag layout
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </SectionCard>

        <SectionCard title="Create a Page" className="mt-10 max-w-xl">
          <form method="post" action={adminPath(slug, `/sites/${site.id}/pages`)} noValidate className="grid gap-4">
            <Field id="page-title" label="Title" name="title" check="title" count="title" summarised error={errorOn("title")} />
            <Field
              id="page-slug"
              error={errorOn("slug")}
              summarised
              label="Address"
              name="slug"
              hint="Lower-case letters, numbers and hyphens, such as tour or news/archive."
            />
            <Button type="submit" className="justify-self-start">
              Create Page
            </Button>
          </form>
        </SectionCard>
      </FormChecks>
    </>
  );
}
