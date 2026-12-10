import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { listArtistsWithSites } from "@/admin/artists";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { listVisibleArtists, ROLE_NAMES, roleAllows } from "@/admin/permissions";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { SiteList } from "@/admin/site-list";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/admin/ui/card";
import { workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Artists" };

const OWNER = { role: "owner", approval: true } as const;

/**
 * Admin home for one Workspace. Owners see every Artist; other Staff see only
 * the Artists they hold a role on.
 */
export default async function AdminHome({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const error = workspaceErrorMessage((await searchParams).error);
  const { staff, workspace } = await requireStaff(slug);
  const all = await listArtistsWithSites(getDb(), workspace.id);
  // Owners see every Artist; everyone else only those they hold a role on.
  const roleOn = staff.isOwner
    ? null
    : new Map((await listVisibleArtists(getDb(), staff)).map((a) => [a.id, a.access]));
  const artists = roleOn ? all.filter((a) => roleOn.has(a.id)) : all;
  const origin = adminOrigin(await headers());

  return (
    <>
      <PageHeader title="Artists" />
      {artists.length > 0 ? (
        <ul className="grid gap-4" aria-label="Artists">
          {artists.map((artist) => (
            <li key={artist.id}>
              <Card>
                <CardHeader className="flex flex-row items-center gap-3">
                  <CardTitle>
                    <h2 className="text-lg font-semibold">
                      {staff.isOwner ? (
                        <Link href={adminPath(slug, `/artists/${artist.id}`)} className="underline-offset-4 hover:underline">
                          {artist.name}
                        </Link>
                      ) : (
                        artist.name
                      )}
                    </h2>
                  </CardTitle>
                  {roleOn ? <Badge variant="secondary">{ROLE_NAMES[roleOn.get(artist.id)!.role]}</Badge> : null}
                  <div className="ml-auto flex gap-4">
                    {roleAllows(roleOn ? roleOn.get(artist.id) : OWNER, "edit-content") ? (
                      <>
                        <Link href={adminPath(slug, `/artists/${artist.id}/news`)} className="text-sm text-primary underline underline-offset-4">
                          News<span className="sr-only">{` of ${artist.name}`}</span>
                        </Link>
                        <Link href={adminPath(slug, `/artists/${artist.id}/gigs`)} className="text-sm text-primary underline underline-offset-4">
                          Gigs<span className="sr-only">{` of ${artist.name}`}</span>
                        </Link>
                        <Link href={adminPath(slug, `/artists/${artist.id}/releases`)} className="text-sm text-primary underline underline-offset-4">
                          Releases<span className="sr-only">{` of ${artist.name}`}</span>
                        </Link>
                        <Link href={adminPath(slug, `/artists/${artist.id}/photo-galleries`)} className="text-sm text-primary underline underline-offset-4">
                          Photo galleries<span className="sr-only">{` of ${artist.name}`}</span>
                        </Link>
                        <Link href={adminPath(slug, `/artists/${artist.id}/video-galleries`)} className="text-sm text-primary underline underline-offset-4">
                          Video galleries<span className="sr-only">{` of ${artist.name}`}</span>
                        </Link>
                      </>
                    ) : null}
                    {roleAllows(roleOn ? roleOn.get(artist.id) : OWNER, "edit-live-content") ? (
                      <>
                        <Link href={adminPath(slug, `/artists/${artist.id}/profile`)} className="text-sm text-primary underline underline-offset-4">
                          Profile<span className="sr-only">{` of ${artist.name}`}</span>
                        </Link>
                        <Link href={adminPath(slug, `/artists/${artist.id}/lineup`)} className="text-sm text-primary underline underline-offset-4">
                          Line-up<span className="sr-only">{` of ${artist.name}`}</span>
                        </Link>
                        <Link href={adminPath(slug, `/artists/${artist.id}/press`)} className="text-sm text-primary underline underline-offset-4">
                          Press quotes<span className="sr-only">{` of ${artist.name}`}</span>
                        </Link>
                      </>
                    ) : null}
                    <Link href={adminPath(slug, `/artists/${artist.id}/media`)} className="text-sm text-primary underline underline-offset-4">
                      Media library<span className="sr-only">{` of ${artist.name}`}</span>
                    </Link>
                  </div>
                </CardHeader>
                <CardContent>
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
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">
          {staff.isOwner ? "No Artists yet." : "You have no roles on any Artist yet."}
        </p>
      )}
      {staff.isOwner ? (
        <section aria-labelledby="add-artist" className="mt-10 max-w-md">
          <h2 id="add-artist" className="mb-4 text-lg font-semibold">
            Add an Artist
          </h2>
          <form method="post" action={adminPath(slug, "/artists")} className="grid gap-4">
            <FormError message={error} />
            <Field id="artist-name" label="Name" name="name" required maxLength={200} />
            <Button type="submit" className="justify-self-start">
              Add Artist
            </Button>
          </form>
        </section>
      ) : null}
    </>
  );
}
