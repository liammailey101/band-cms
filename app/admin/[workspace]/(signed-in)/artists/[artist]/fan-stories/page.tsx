import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/admin/components/notice";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { EmptyList } from "@/admin/components/empty-list";
import { Button } from "@/admin/ui/button";
import { PageHeader } from "@/admin/components/page-header";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDay, isoSiteDate } from "@/content/dates";
import { getDb } from "@/db/client";
import { listFanStories } from "@/fans/fan-stories";
import { FAN_STORY_STATUS } from "@/admin/components/fan-story-status";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Fan stories" };

/** The Artist's Fan stories, newest first, whatever their status. For owners and Editors of the Artist. */
export default async function FanStoriesScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const filter = readListFilter(LIST_FILTERS["fan-stories"], query);
  const { artist, stories } = await listFanStories(getDb(), staff, artistId, { filter, page: await pageRequestFor(getDb(), staff.id, "fan-stories", query) }).catch(notFoundOnRefusal);
  const base = adminPath(slug, `/artists/${artist.id}/fan-stories`);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Fan stories`}
        back={{ href: adminPath(slug), label: "Artists" }}
      >
        Fans send these from any of {artist.name}&apos;s Sites with the Fan stories Component. Each shows on the Sites once you approve it.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Fan story deleted.</Notice> : null}
      {stories.total === 0 && !isFiltered(filter) ? (
        <EmptyList
          title="No fan stories yet"
        >
          {`Fans send these from any of ${artist.name}'s Sites with the Fan stories Component. Each one waits here for you to approve it.`}
        </EmptyList>
      ) : (
        <>
          <FilterBar workspace={slug} path={`/artists/${artistId}/fan-stories`} id="fan-stories" spec={LIST_FILTERS["fan-stories"]} filter={filter} total={stories.total} noun={["fan story", "fan stories"]} />
          {stories.total === 0 ? (
            <p className="text-sm text-muted-foreground">No fan stories match these filters.</p>
          ) : (
            <>
              <Table data-cards="">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Story</TableHead>
                    <TableHead scope="col">From</TableHead>
                    <TableHead scope="col">Sent</TableHead>
                    <TableHead scope="col">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stories.items.map((story) => (
                    <TableRow key={story.id}>
                      <TableCell data-card="title" className="font-medium">
                        <Link href={`${base}/${story.id}`} className="underline underline-offset-4">
                          {story.title}
                        </Link>
                      </TableCell>
                      <TableCell>{story.authorName}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatSiteDay(isoSiteDate(story.createdAt), "short")}</TableCell>
                      <TableCell data-card="status">
                        <Badge variant={FAN_STORY_STATUS[story.status].badge}>{FAN_STORY_STATUS[story.status].label}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={`/artists/${artist.id}/fan-stories`} query={filter} list="fan-stories" paged={stories} noun={["fan story", "fan stories"]} />
            </>
          )}
        </>
      )}
    </>
  );
}
