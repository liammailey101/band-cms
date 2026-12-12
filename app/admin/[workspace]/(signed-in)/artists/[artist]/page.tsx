import type { Metadata } from "next";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { findArtist } from "@/admin/artists";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminOrigin, adminPath, requireOwner } from "@/admin/request-context";
import { SiteList } from "@/admin/site-list";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { BASE_TEMPLATES, BLANK_CHOICE } from "@/templates/base-templates";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; form?: string; contributors?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Artist", await searchParams) };
}

/** One Artist: rename it, add Sites, or remove it. Workspace owners only. */
export default async function ArtistPage({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  // The Add a Site form's controls are site-…, the Rename form's artist-name.
  const prefix = query.form === "site" ? "site" : "artist";
  const problems = problemsFromQuery(query).map((p) =>
    p.field === "template" ? { ...p, id: `site-template-${BLANK_CHOICE.id}` } : p.field ? { ...p, id: `${prefix}-${p.field}` } : p,
  );
  const siteProblem = (field: string) => (query.form === "site" ? problems.find((p) => p.field === field)?.message : undefined);
  const { workspace } = await requireOwner(slug);
  const artist = await findArtist(getDb(), workspace.id, artistId);
  if (!artist) notFound();
  const origin = adminOrigin(await headers());
  const base = adminPath(slug, `/artists/${artist.id}`);

  return (
    <>
      <PageHeader title={artist.name} back={{ href: adminPath(slug), label: workspace.name }} />
      <FormChecks idPrefix="artist" problems={problems}>
        {query.contributors ? <Notice className="mb-6">Artist contributor settings saved.</Notice> : null}

        <div className="grid gap-6">
          <SectionCard title="Sites">
              {artist.sites.length > 0 ? (
                <SiteList adminOrigin={origin} sites={artist.sites} designHref={(siteId) => adminPath(slug, `/sites/${siteId}`)} />
              ) : (
                <p className="text-sm text-muted-foreground">No Sites yet.</p>
              )}
              <form method="post" action={`${base}/sites`} noValidate className="grid max-w-md gap-4">
                <h3 className="font-medium">Add a Site</h3>
                <Field id="site-name" label="Name" name="name" placeholder="Main site" error={siteProblem("name")} summarised />
                <Field
                  id="site-subdomain"
                  label="Address"
                  name="subdomain"
                  error={siteProblem("subdomain")}
                  summarised
                  suffix={`.${platformDomain()}`}
                  hint="Letters, numbers and hyphens."
                />
                <fieldset className="grid gap-3">
                  <legend className="mb-1 text-sm font-medium">Start from</legend>
                  {[BLANK_CHOICE, ...BASE_TEMPLATES].map((template) => (
                    <div key={template.id} className="flex items-start gap-2">
                      <input
                        type="radio"
                        id={`site-template-${template.id}`}
                        name="template"
                        value={template.id}
                        defaultChecked={template.id === BLANK_CHOICE.id}
                        aria-describedby={`site-template-${template.id}-about`}
                        className="mt-1 size-4 accent-primary"
                      />
                      <div className="grid gap-0.5">
                        <Label htmlFor={`site-template-${template.id}`}>{template.name}</Label>
                        <p id={`site-template-${template.id}-about`} className="text-sm text-muted-foreground">
                          {template.description}
                        </p>
                      </div>
                    </div>
                  ))}
                  <p className="text-sm text-muted-foreground">
                    A Base template gives the Site ready-made Pages, a Site frame, Detail layouts and a Theme, all live and showing this Artist&apos;s
                    Content. They are copies: change anything.
                  </p>
                </fieldset>
                <Button type="submit" className="justify-self-start">
                  Add Site
                </Button>
              </form>
            </SectionCard>

          <SectionCard title="Artist contributors">
              <p className="max-w-prose text-sm text-muted-foreground">
                People from the Artist with their own login, who may edit this Artist&apos;s Content (news, gigs, releases, galleries) but not its
                Pages or Theme. While their changes need Approval they submit them to Staff, and cannot change the profile, Line-up or press
                quotes, which go live as soon as they are saved. Give someone the role on the Staff screen once this is on.
              </p>
              <form method="post" action={`${base}/contributors`} className="grid max-w-md gap-4">
                <div className="flex items-center gap-2">
                  <input id="contributors-enabled" name="enabled" type="checkbox" defaultChecked={artist.contributorsEnabled} className="size-4 accent-primary" />
                  <Label htmlFor="contributors-enabled">Allow Artist contributors</Label>
                </div>
                <div className="flex items-center gap-2">
                  <input id="contributors-approval" name="approval" type="checkbox" defaultChecked={artist.contributorApproval} className="size-4 accent-primary" />
                  <Label htmlFor="contributors-approval">Their changes need Staff Approval before going live</Label>
                </div>
                <Button type="submit" variant="secondary" className="justify-self-start">
                  Save contributor settings
                </Button>
              </form>
            </SectionCard>

          <SectionCard title="Rename">
              <form method="post" action={`${base}/rename`} noValidate className="grid max-w-md gap-4">
                <Field id="artist-name" label="Name" name="name" defaultValue={artist.name} error={query.form === "site" ? undefined : problems.find((p) => p.field === "name")?.message} summarised />
                <Button type="submit" variant="secondary" className="justify-self-start">
                  Rename
                </Button>
              </form>
            </SectionCard>

          <SectionCard title="Export">
              <p className="max-w-prose text-sm text-muted-foreground">
                Everything this Artist would take with it if it left: all its Content (news, gigs, releases, galleries, profile, Line-up and press
                quotes) as JSON, and the original of every media file, in one .zip archive. A large Artist&apos;s archive can take a while to download.
              </p>
              <form method="post" action={`${base}/export`}>
                <Button type="submit" variant="secondary">
                  Download export
                </Button>
              </form>
            </SectionCard>

          <SectionCard title="Remove">
              <Button asChild variant="destructive-outline">
                <Link href={`${base}/remove`}>{`Remove ${artist.name}…`}</Link>
              </Button>
            </SectionCard>
        </div>
      </FormChecks>
    </>
  );
}
