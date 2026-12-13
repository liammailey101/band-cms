import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalNotice, itemNotice } from "@/admin/components/approval-controls";
import { ContentSaveBar } from "@/admin/components/content-save-bar";
import { SOCIAL_NOTICES, SocialPostFields } from "@/admin/components/social-post-fields";
import { socialPanelFor } from "@/social/posts";
import { socialRequestPanelFor } from "@/social/requests";
import { SOCIAL_SEND_AT_FIELD } from "@/admin/social-fields";
import { roleAllows } from "@/admin/permissions";
import { approvalOf } from "@/content/approvals";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { GIG_FIELDS, gigFormValues } from "@/admin/gig-form";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { formatSiteDay } from "@/content/dates";
import { pendingBandsintownChanges } from "@/content/bandsintown";
import { editableGig, gigName, gigsArtist, GIG_STATUS_LABELS, gigsNeedingAttention } from "@/content/gigs";
import { getDb } from "@/db/client";

const BANDSINTOWN_FIELD_LABELS = {
  date: "Date",
  time: "Time",
  venue: "Venue",
  city: "City",
  country: "Country",
  ticketUrl: "Ticket link",
  status: "Status",
  supportActs: "Support acts",
} as const;

/** A Gig field's value in words, for comparing versions. */
function shownValue(value: unknown) {
  if (Array.isArray(value)) return value.length > 0 ? value.join(", ") : "None";
  if (typeof value === "string" && value in GIG_STATUS_LABELS) return GIG_STATUS_LABELS[value as keyof typeof GIG_STATUS_LABELS];
  return value === null || value === "" ? "None" : String(value);
}

const BANDSINTOWN_NOTICES = {
  take: "Bandsintown's changes are in the Draft below. Check them, then publish.",
  keep: "Kept your version. You'll be asked again if Bandsintown changes this Gig.",
} as const;

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string; social?: string; bandsintown?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit Gig", await searchParams) };
}

/** Edit and publish one Gig. Editors of the Artist and owners only. */
export default async function GigScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: gigId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await gigsArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const gig = await editableGig(db, staff, artist.id, gigId).catch(notFoundOnRefusal);
  const attention = (await gigsNeedingAttention.among(db, artist.id, [gig.id])).get(gig.id);
  const approval = await approvalOf(db, "gig", gig.id);
  const fromBandsintown = await pendingBandsintownChanges(db, artist.id, gig.id);
  const list = adminPath(slug, `/artists/${artist.id}/gigs`);
  const base = `${list}/${gig.id}`;
  const problems = problemsFromQuery(query);
  const notice = query.bandsintown ? BANDSINTOWN_NOTICES[query.bandsintown as keyof typeof BANDSINTOWN_NOTICES] ?? null : (query.social && SOCIAL_NOTICES[query.social]) || itemNotice(query);
  const canPublish = roleAllows(artist.access, "publish-content");
  const socialPanel = canPublish ? await socialPanelFor(db, staff, artist.id, "gig", gig.id, { hasImage: false }) : null;
  const socialRequest = canPublish ? null : await socialRequestPanelFor(db, staff, artist.id, "gig", gig.id, { hasImage: false });
  const published = gig.status !== "draft";

  return (
    <>
      <PageHeader title={gigName(gig.draft)} back={{ href: list, label: `${artist.name}: Gigs` }}>
        <span className="mr-2">{formatSiteDay(gig.draft.date)}</span>
        <ContentStatusBadge status={gig.status} />
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />
      <NeedsAttentionNotice problems={attention} className="mb-6" />
      <FormChecks idPrefix="gig" problems={problems}>

        {fromBandsintown ? (
          <SectionCard title="Bandsintown has changed this Gig" className="mb-8 max-w-3xl">
            <p className="mb-4 text-sm text-muted-foreground">This Gig was edited here, so Bandsintown&apos;s newer details were not copied over. Take them into the Draft, or keep your version.</p>
            {fromBandsintown.length > 0 ? (
              <table className="mb-4 w-full text-left text-sm">
                <caption className="sr-only">Differences between this Gig and Bandsintown</caption>
                <thead>
                  <tr className="border-b">
                    <th scope="col" className="py-2 pr-4 font-medium">Field</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Here</th>
                    <th scope="col" className="py-2 font-medium">On Bandsintown</th>
                  </tr>
                </thead>
                <tbody>
                  {fromBandsintown.map((change) => (
                    <tr key={change.key} className="border-b last:border-0">
                      <th scope="row" className="py-2 pr-4 font-medium">{BANDSINTOWN_FIELD_LABELS[change.key]}</th>
                      <td className="py-2 pr-4">{shownValue(change.now)}</td>
                      <td className="py-2">{shownValue(change.bandsintown)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <form method="post" action={`${base}/bandsintown/take`}>
                <Button type="submit">Take Bandsintown&apos;s changes</Button>
              </form>
              <form method="post" action={`${base}/bandsintown/keep`}>
                <Button type="submit" variant="outline">
                  Keep my version
                </Button>
              </form>
            </div>
          </SectionCard>
        ) : null}

        <form method="post" action={`${base}/save`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="gig" fields={GIG_FIELDS} values={gigFormValues(gig.draft)} problems={problems} />
          {socialPanel ? <SocialPostFields panel={socialPanel} idPrefix="gig" /> : null}
          {socialRequest ? (
            <SocialPostFields
              panel={socialRequest.panel}
              idPrefix="gig"
              intro="Sent when Staff approve this, or at the time you give if that is later."
              values={socialRequest.request ?? undefined}
              sendAtError={problems.find((p) => p.field === SOCIAL_SEND_AT_FIELD)?.message ?? null}
            />
          ) : null}
          <ContentSaveBar base={base} access={artist.access} approval={approval} />
        </form>
      </FormChecks>

      <SectionCard title="More" className="mt-10 max-w-xl">
        <div className="flex flex-wrap gap-3">
          {gig.hasDraft && published ? (
            <form method="post" action={`${base}/discard`}>
              <Button type="submit" variant="outline">
                Discard unpublished changes
              </Button>
            </form>
          ) : null}
          {published && socialPanel ? (
            <Button asChild variant="outline">
              <Link href={adminPath(slug, `/artists/${artist.id}/social/post?type=gig&item=${gig.id}`)}>Post again…</Link>
            </Button>
          ) : null}
          {published && canPublish ? (
            <form method="post" action={`${base}/unpublish`}>
              <Button type="submit" variant="outline">
                Unpublish
              </Button>
            </form>
          ) : null}
          {!published || canPublish ? (
            <Button asChild variant="destructive-outline">
              <Link href={`${base}/delete`}>Delete…</Link>
            </Button>
          ) : null}
        </div>
      </SectionCard>
    </>
  );
}
