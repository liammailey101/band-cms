import type { Metadata } from "next";
import { titleWithProblems } from "@/admin/forms/problems";
import { headers } from "next/headers";
import Link from "next/link";
import { listArtistsWithSites } from "@/admin/artists";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { EmptyList } from "@/admin/components/empty-list";
import { PageHeader } from "@/admin/components/page-header";
import { listVisibleArtists, ROLE_NAMES, roleAllows } from "@/admin/permissions";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { SiteList } from "@/admin/site-list";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Artists", await searchParams) };
}

const OWNER = { role: "owner", approval: true } as const;

/**
 * Admin home for one Workspace. Owners see every Artist; other Staff see only
 * the Artists they hold a role on.
 */
export default async function AdminHome({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const { staff, workspace } = await requireStaff(slug);
  const db = getDb();
  // Owners see every Artist; everyone else only those they hold a role on.
  const roleOn = staff.isOwner
    ? null
    : new Map((await listVisibleArtists(db, staff)).map((a) => [a.id, a.access]));
  const filter = readListFilter(LIST_FILTERS.artists, query);
  const artists = await listArtistsWithSites(db, workspace.id, {
    filter,
    only: roleOn ? [...roleOn.keys()] : undefined,
    page: await pageRequestFor(db, staff.id, "artists", query),
  });
  const origin = adminOrigin(await headers());

  return (
    <>
      <PageHeader
        title="Artists"
        actions={
          staff.isOwner ? (
            <Button asChild>
              <Link href={adminPath(slug, "/artists/new")}>Add an Artist</Link>
            </Button>
          ) : null
        }
      />
      {artists.total === 0 && !isFiltered(filter) ? (
        staff.isOwner ? (
          <EmptyList
            title="No Artists yet"
            actions={
              <Button asChild>
                <Link href={adminPath(slug, "/artists/new")}>Add your first Artist</Link>
              </Button>
            }
          >
            Add each solo act or band your company manages, then give each one its Sites.
          </EmptyList>
        ) : (
          <EmptyList title="No Artists yet">You have no roles on any Artist yet. A Workspace owner can give you one from Staff and roles.</EmptyList>
        )
      ) : (
        <>
          <FilterBar workspace={slug} path="" id="artists" spec={LIST_FILTERS.artists} filter={filter} total={artists.total} noun={["Artist", "Artists"]} />
            {artists.total > 0 ? (
              <>
                <ul className="divide-y rounded-lg border bg-card" aria-label="Artists">
                  {artists.items.map((artist) => (
                    <li key={artist.id} className="grid gap-2 px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                            <h2 className="text-base font-semibold">
                              {staff.isOwner ? (
                                <Link href={adminPath(slug, `/artists/${artist.id}`)} className="underline-offset-4 hover:underline">
                                  {artist.name}
                                </Link>
                              ) : (
                                artist.name
                              )}
                            </h2>
                          {roleOn ? <Badge variant="muted">{ROLE_NAMES[roleOn.get(artist.id)!.role]}</Badge> : null}
                          <div className="flex flex-wrap gap-x-4 gap-y-1 lg:ml-auto">
                            {roleAllows(roleOn ? roleOn.get(artist.id) : OWNER, "edit-content") ? (
                              <>
                                <Link href={adminPath(slug, `/artists/${artist.id}/news`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  News<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                                <Link href={adminPath(slug, `/artists/${artist.id}/gigs`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  Gigs<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                                <Link href={adminPath(slug, `/artists/${artist.id}/releases`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  Releases<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                                <Link href={adminPath(slug, `/artists/${artist.id}/photo-galleries`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  Photo galleries<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                                <Link href={adminPath(slug, `/artists/${artist.id}/video-galleries`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  Video galleries<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                                <Link href={adminPath(slug, `/artists/${artist.id}/songs`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  Songs<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                              </>
                            ) : null}
                            {roleAllows(roleOn ? roleOn.get(artist.id) : OWNER, "edit-live-content") ? (
                              <>
                                <Link href={adminPath(slug, `/artists/${artist.id}/profile`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  Profile<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                                <Link href={adminPath(slug, `/artists/${artist.id}/lineup`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  Line-up<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                                <Link href={adminPath(slug, `/artists/${artist.id}/press`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                  Press quotes<span className="sr-only">{` of ${artist.name}`}</span>
                                </Link>
                              </>
                            ) : null}
                            <Link href={adminPath(slug, `/artists/${artist.id}/media`)} className="inline-flex min-h-6 items-center text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                              Media library<span className="sr-only">{` of ${artist.name}`}</span>
                            </Link>
                          </div>
                        </div>
                        <div className="text-muted-foreground">
                          {artist.sites.length > 0 ? (
                            <SiteList
                              adminOrigin={origin}
                              sites={artist.sites}
                              designHref={
                                roleAllows(roleOn ? roleOn.get(artist.id) : OWNER, "edit-design")
                                  ? (siteId) => adminPath(slug, `/sites/${siteId}`)
                                  : undefined
                              }
                            />
                          ) : (
                            <p className="text-sm text-muted-foreground">No Sites yet.</p>
                          )}
                        </div>
                    </li>
                  ))}
                </ul>
                <ListPager workspace={slug} path="" query={filter} list="artists" paged={artists} noun={["Artist", "Artists"]} />
              </>
            ) : (
              <p className="text-muted-foreground">No Artists match these filters.</p>
            )}
        </>
      )}
    </>
  );
}
