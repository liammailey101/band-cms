import type { Metadata } from "next";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { BANDSINTOWN_ARTIST_MESSAGES } from "@/admin/forms/messages";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { bandsintownForStaff } from "@/content/bandsintown";
import { formatSiteDateTime, formatSiteDay } from "@/content/dates";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; connected?: string; synced?: string; disconnected?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Bandsintown", await searchParams) };
}

/** Connect the Artist's Bandsintown, see how syncing goes, and the Gigs waiting on a decision. For owners and Editors. */
export default async function BandsintownScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const errorOn = (name: string) => problems.find((p) => p.field === name)?.message ?? null;
  const { staff } = await requireStaff(slug);
  const { artist, connection, held } = await bandsintownForStaff(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const base = adminPath(slug, `/artists/${artist.id}/bandsintown`);
  const gigs = adminPath(slug, `/artists/${artist.id}/gigs`);
  const lastError = workspaceErrorMessage(connection?.lastSyncError ?? undefined);
  const counts = connection?.lastSyncCounts;

  return (
    <>
      <PageHeader title={`${artist.name}: Bandsintown`} back={{ href: gigs, label: "Gigs" }}>
        Gigs on {artist.name}&apos;s Bandsintown are added here and kept up to date every few hours. Gigs edited here are never overwritten: changes from Bandsintown wait for you to take or keep.
      </PageHeader>
      <FormChecks idPrefix="bandsintown" problems={problems}>
        {query.connected ? <Notice className="mb-6">Connected, and upcoming Gigs synced.</Notice> : null}
        {query.synced ? <Notice className="mb-6">Synced.</Notice> : null}
        {query.disconnected ? <Notice className="mb-6">Disconnected. Synced Gigs stay as ordinary Gigs.</Notice> : null}
        <div className="grid gap-6">
          {connection ? (
            <SectionCard title={`Connected to ${connection.bandsintownArtist} on Bandsintown`}>
              <p className="text-sm">
                {connection.lastSyncedAt ? `Last synced ${formatSiteDateTime(connection.lastSyncedAt)} (UK time).` : "Not synced yet."}{" "}
                {counts && !lastError ? `${counts.added} added, ${counts.updated} updated, ${counts.held} waiting for you.` : ""}{" "}
                {connection.publishNew ? "New Gigs go live straight away." : "New Gigs are added as Drafts."}
              </p>
              {lastError ? (
                <p className="text-sm font-medium text-destructive" role="status">
                  {`The last sync didn't work: ${lastError}`}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-3">
                <form method="post" action={`${base}/sync`}>
                  <Button type="submit">Sync now</Button>
                </form>
                <form method="post" action={`${base}/disconnect`}>
                  <Button type="submit" variant="destructive-outline">
                    Disconnect
                  </Button>
                </form>
              </div>
            </SectionCard>
          ) : null}
          {held.length > 0 ? (
            <SectionCard title="Gigs with Bandsintown changes waiting">
              <ul className="grid gap-1 text-sm">
                {held.map((gig) => (
                  <li key={gig.id}>
                    <Link href={`${gigs}/${gig.id}`} className="underline underline-offset-4">
                      {`${formatSiteDay(gig.date, "short")}: ${gig.city ? `${gig.venue}, ${gig.city}` : gig.venue}`}
                    </Link>
                  </li>
                ))}
              </ul>
            </SectionCard>
          ) : null}
          <SectionCard title={connection ? "Connect again" : "Connect Bandsintown"}>
            <form method="post" action={`${base}/connect`} noValidate className="grid max-w-md gap-4">
              <Field
                id="bandsintown-bandsintownArtist"
                name="bandsintownArtist"
                label="Artist on Bandsintown"
                required
                check="name"
                data-messages={JSON.stringify(BANDSINTOWN_ARTIST_MESSAGES)}
                defaultValue={connection?.bandsintownArtist ?? artist.name}
                hint="The name as it is on Bandsintown, or its artist ID such as id_12345."
                error={errorOn("bandsintownArtist")}
                summarised
              />
              <Field
                id="bandsintown-apiKey"
                name="apiKey"
                type="password"
                autoComplete="off"
                label="API key"
                required
                maxLength={200}
                hint="In Bandsintown for Artists: Settings → General → Get API key (or Copy API key). It is stored encrypted."
                error={errorOn("apiKey")}
                summarised
              />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="publishNew" defaultChecked={connection?.publishNew ?? true} className="size-4" />
                Publish new Gigs from Bandsintown straight away
              </label>
              <Button type="submit" className="justify-self-start">
                Connect and sync
              </Button>
            </form>
          </SectionCard>
        </div>
      </FormChecks>
    </>
  );
}
