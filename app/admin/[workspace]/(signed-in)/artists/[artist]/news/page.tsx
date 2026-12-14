import { NeedsAttentionBadge } from "@/admin/components/needs-attention";
import { MadeByAiBadge } from "@/admin/components/made-by-ai-badge";
import type { Metadata } from "next";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { Notice } from "@/admin/components/notice";
import { ContentBulk, RowTick } from "@/admin/components/bulk-panels";
import { SelectAllRows } from "@/admin/components/bulk-select";
import { FilterBar } from "@/admin/components/filter-bar";
import { ListPager } from "@/admin/components/list-pager";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDate } from "@/content/dates";
import { listNewsPosts, newsArtist, newsNeedingAttention } from "@/content/news";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("News", await searchParams) };
}

/** An Artist's News posts, newest first, and a form to start one. For Editors of the Artist and owners. */
export default async function NewsScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await newsArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const filter = readListFilter(LIST_FILTERS["news"], query);
  const posts = await listNewsPosts(db, staff, artist.id, { filter, page: await pageRequestFor(db, staff.id, "news", query) });
  const attention = await newsNeedingAttention.among(db, artist.id, posts.items.map((item) => item.id));
  const base = adminPath(slug, `/artists/${artist.id}/news`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title={`${artist.name}: News`} back={{ href: adminPath(slug), label: "Artists" }}>
        News posts show on every one of {artist.name}&apos;s Sites that lists news.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">News post deleted.</Notice> : null}
      <FilterBar workspace={slug} path={`/artists/${artist.id}/news`} id="news" spec={LIST_FILTERS["news"]} filter={filter} total={posts.total} noun={["News post", "News posts"]} />
      <ContentBulk query={query} filter={filter} base={base} formId="news-bulk" noun={["News post", "News posts"]} canPublish={roleAllows(artist.access, "publish-content")} total={posts.total} />

      {posts.total > 0 ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <SelectAllRows formId="news-bulk" />
                </TableHead>
                <TableHead scope="col">News post</TableHead>
                <TableHead scope="col">Date</TableHead>
                <TableHead scope="col">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {posts.items.map((post) => (
                <TableRow key={post.id}>
                  <TableCell>
                    <RowTick formId="news-bulk" id={post.id} name={post.title} />
                  </TableCell>
                  <TableCell className="font-medium">
                    <Link href={`${base}/${post.id}`} className="underline underline-offset-4">
                      {post.title}
                    </Link>
                  </TableCell>
                  <TableCell>{post.publishedAt ? formatSiteDate(post.publishedAt) : "Not set"}</TableCell>
                  <TableCell>
                    <ContentStatusBadge status={post.status} />
                    {attention.has(post.id) ? <NeedsAttentionBadge /> : null}
                    {post.madeByAi ? <MadeByAiBadge /> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPager workspace={slug} path={`/artists/${artist.id}/news`} query={filter} list="news" paged={posts} noun={["News post", "News posts"]} />
        </>
      ) : (
        <p className="text-muted-foreground">{isFiltered(filter) ? "No News posts match these filters." : "No News posts yet."}</p>
      )}

      <SectionCard title="Write a News post" className="mt-10 max-w-xl">
        <FormChecks idPrefix="news" problems={problems}>
          <form method="post" action={`${base}/create`} noValidate className="grid gap-4">
            <Field id="news-title" label="Title" name="title" check="title" count="title" summarised error={problems.find((p) => p.field === "title")?.message} />
            <Button type="submit" className="justify-self-start">
              Start writing
            </Button>
          </form>
        </FormChecks>
      </SectionCard>
    </>
  );
}
