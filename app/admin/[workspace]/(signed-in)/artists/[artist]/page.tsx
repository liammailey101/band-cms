import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { findArtist } from "@/admin/artists";
import { adminOrigin, adminPath, requireOwner } from "@/admin/request-context";
import { SiteList } from "@/admin/site-list";
import { Alert, AlertDescription } from "@/admin/ui/alert";
import { Button } from "@/admin/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/admin/ui/card";
import { Field } from "@/admin/ui/field";
import { PageHeader } from "@/admin/ui/page-header";
import { workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Artist" };

/** One Artist: rename it, add Sites, or remove it. Workspace owners only. */
export default async function ArtistPage({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const error = workspaceErrorMessage((await searchParams).error);
  const { workspace } = await requireOwner(slug);
  const artist = await findArtist(getDb(), workspace.id, artistId);
  if (!artist) notFound();
  const origin = adminOrigin(await headers());
  const base = adminPath(slug, `/artists/${artist.id}`);

  return (
    <>
      <PageHeader title={artist.name} back={{ href: adminPath(slug), label: workspace.name }} />
      {error ? (
        <Alert variant="destructive" className="mb-6">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-lg font-semibold">Sites</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6">
            {artist.sites.length > 0 ? (
              <SiteList adminOrigin={origin} sites={artist.sites} />
            ) : (
              <p className="text-sm text-muted-foreground">No Sites yet.</p>
            )}
            <form method="post" action={`${base}/sites`} className="grid max-w-md gap-4">
              <h3 className="font-medium">Add a Site</h3>
              <Field id="site-name" label="Name" name="name" required maxLength={200} placeholder="Main site" />
              <Field
                id="site-subdomain"
                label="Address"
                name="subdomain"
                required
                maxLength={63}
                pattern="[A-Za-z0-9\-]+"
                suffix={`.${platformDomain()}`}
                hint="Letters, numbers and hyphens."
              />
              <Button type="submit" className="justify-self-start">
                Add Site
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-lg font-semibold">Rename</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form method="post" action={`${base}/rename`} className="grid max-w-md gap-4">
              <Field id="artist-name" label="Name" name="name" required maxLength={200} defaultValue={artist.name} />
              <Button type="submit" variant="secondary" className="justify-self-start">
                Rename
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-lg font-semibold">Remove</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Button asChild variant="destructive">
              <Link href={`${base}/remove`}>{`Remove ${artist.name}…`}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
