import type { Metadata } from "next";
import Link from "next/link";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal, WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import type { SocialNetwork } from "@/db/schema";
import { formatSiteDateTime } from "@/content/dates";
import { SOCIAL_NETWORKS_FIELD } from "@/admin/social-fields";
import { offeredMetaPages, socialAccountsForStaff } from "@/social/accounts";
import { NETWORK_NAMES as POST_NETWORK_NAMES, socialLogFor } from "@/social/posts";
import { metaGateway } from "@/social/meta";
import { tiktokGateway } from "@/social/tiktok";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; pick?: string; connected?: string; disconnected?: string; defaults?: string; posted?: string; changed?: string; cancelled?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Social accounts", await searchParams) };
}

const POSTED_NOTICES: Record<string, string> = {
  sent: "Posted. The social log below has links to the posts.",
  scheduled: "Scheduled. You can change or cancel it below until it goes.",
  failed: "A social network refused the post. The social log below says why, and we've emailed you.",
};

const CONNECTED_NOTICES: Record<string, string> = {
  both: "Connected the Facebook Page and its Instagram account.",
  facebook: "Connected the Facebook Page. It has no Instagram account linked, so Instagram isn't connected.",
  tiktok: "Connected the TikTok account.",
};

const NETWORK_NAMES: Record<SocialNetwork, string> = { facebook: "Facebook Page", instagram: "Instagram", tiktok: "TikTok" };

/**
 * The Artist's Social accounts (CONTEXT.md: Social account): connect its
 * Facebook Page and Instagram account through Facebook's own sign-in, and
 * its TikTok account through TikTok's, and
 * disconnect them. For owners and Editors, when the Main Site is on Plus.
 */
export default async function SocialAccountsScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const { artist, available, accounts } = await socialAccountsForStaff(db, staff, artistId).catch(notFoundOnRefusal);
  const base = adminPath(slug, `/artists/${artist.id}/social`);
  const configured = metaGateway() !== null;
  const tiktokConfigured = tiktokGateway() !== null;
  const pages = query.pick
    ? await offeredMetaPages(db, staff, artist.id, query.pick).catch((error) => {
        if (error instanceof WorkspaceError) return null;
        throw error;
      })
    : null;
  const problems = problemsFromQuery(query).map((problem) => (problem.field === "page" && pages?.[0] ? { ...problem, id: `social-page-${pages[0].id}` } : problem));
  const pageError = problems.find((problem) => problem.field === "page")?.message ?? null;
  const socialLog = await socialLogFor(db, staff, artist.id);
  const meta = accounts.filter((account) => account.network === "facebook" || account.network === "instagram");
  const tiktok = accounts.find((account) => account.network === "tiktok") ?? null;

  return (
    <>
      <PageHeader title={`${artist.name}: Social accounts`} back={{ href: adminPath(slug), label: "Artists" }}>
        Connect {artist.name}&apos;s accounts so Staff can post Content to them when they publish it. Band CMS never sees the band&apos;s passwords.
      </PageHeader>
      <FormChecks idPrefix="social" problems={problems}>
        {query.connected ? (
          <Notice className="mb-6">{CONNECTED_NOTICES[query.connected] ?? CONNECTED_NOTICES.facebook}</Notice>
        ) : null}
        {query.defaults ? <Notice className="mb-6">Default networks saved.</Notice> : null}
        {query.posted ? <Notice className="mb-6">{POSTED_NOTICES[query.posted] ?? POSTED_NOTICES.sent}</Notice> : null}
        {query.changed ? <Notice className="mb-6">Scheduled Social post changed.</Notice> : null}
        {query.cancelled ? <Notice className="mb-6">Scheduled Social post cancelled. Nothing will be posted.</Notice> : null}
        {query.disconnected ? <Notice className="mb-6">Disconnected. Nothing more will be posted there.</Notice> : null}
        {!available ? <Notice className="mb-6">Social posting needs {artist.name}&apos;s Main Site to be on the Plus Plan. A Workspace owner can change it under Billing.</Notice> : null}
        {available && !configured && !tiktokConfigured ? <Notice className="mb-6">Social posting isn&apos;t switched on yet.</Notice> : null}

        <div className="grid gap-6">
          {pages ? (
            <SectionCard title="Pick the Artist's Facebook Page">
              {pages.length === 0 ? (
                <p className="text-sm">That Facebook account doesn&apos;t manage any Pages. Sign in to Facebook as someone who manages {artist.name}&apos;s Page, then press Connect again.</p>
              ) : (
                <form method="post" action={`${base}/meta/choose`} className="grid max-w-md gap-4">
                  <input type="hidden" name="state" value={query.pick} />
                  <fieldset data-invalid={pageError ? "" : undefined} className={FIELD_GROUP}>
                    <legend className="mb-1 text-sm font-medium">Facebook Page</legend>
                    {pageError ? (
                      <p id="social-page-error" className="text-sm font-medium text-destructive">
                        {pageError}
                      </p>
                    ) : null}
                    {pages.map((page) => (
                      <div key={page.id} className="flex items-center gap-2">
                        <input type="radio" id={`social-page-${page.id}`} name="page" value={page.id} className="size-4 accent-primary" aria-describedby={pageError ? "social-page-error" : undefined} />
                        <Label htmlFor={`social-page-${page.id}`}>{page.instagram ? `${page.name} (Instagram @${page.instagram})` : `${page.name} (no Instagram account linked)`}</Label>
                      </div>
                    ))}
                  </fieldset>
                  <Button type="submit" className="justify-self-start">
                    Use this Page
                  </Button>
                </form>
              )}
            </SectionCard>
          ) : null}

          <SectionCard title="Facebook and Instagram">
            {meta.length === 0 ? (
              <p className="text-sm text-muted-foreground">Not connected.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {meta.map((account) => (
                  <li key={account.network} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{`${NETWORK_NAMES[account.network]}:`}</span>
                    <span>{account.name}</span>
                    {account.needsReconnect ? <Badge variant="destructive">Needs connecting again</Badge> : null}
                  </li>
                ))}
              </ul>
            )}
            <p className="max-w-prose text-sm text-muted-foreground">
              Instagram needs a professional (business or creator) account linked to the Artist&apos;s Facebook Page. You&apos;ll sign in to Facebook, allow Band CMS, then pick the Page.
            </p>
            <div className="flex flex-wrap gap-3">
              <form method="post" action={`${base}/meta/connect`}>
                <Button type="submit" disabled={!available || !configured}>
                  {meta.length > 0 ? "Connect again" : "Connect Facebook and Instagram"}
                </Button>
              </form>
              {meta.length > 0 ? (
                <form method="post" action={`${base}/disconnect`}>
                  <input type="hidden" name="network" value="facebook" />
                  <Button type="submit" variant="destructive-outline">
                    Disconnect Facebook and Instagram
                  </Button>
                </form>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard title="TikTok">
            {tiktok ? (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span>{tiktok.name}</span>
                {tiktok.needsReconnect ? <Badge variant="destructive">Needs connecting again</Badge> : null}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Not connected.</p>
            )}
            <p className="max-w-prose text-sm text-muted-foreground">
              TikTok takes photos and videos, so items with an image or an uploaded video can be posted there. You&apos;ll sign in to TikTok as the band and allow Band CMS. Until TikTok has reviewed Band CMS, posts can only go to a private account, seen by its owner only.
            </p>
            <div className="flex flex-wrap gap-3">
              <form method="post" action={`${base}/tiktok/connect`}>
                <Button type="submit" disabled={!available || !tiktokConfigured}>
                  {tiktok ? "Connect TikTok again" : "Connect TikTok"}
                </Button>
              </form>
              {tiktok ? (
                <form method="post" action={`${base}/disconnect`}>
                  <input type="hidden" name="network" value="tiktok" />
                  <Button type="submit" variant="destructive-outline">
                    Disconnect TikTok
                  </Button>
                </form>
              ) : null}
            </div>
            {available && !tiktokConfigured ? <p className="text-sm text-muted-foreground">Posting to TikTok isn&apos;t switched on yet.</p> : null}
          </SectionCard>

          {accounts.length > 0 ? (
            <SectionCard title="Default networks">
              <form method="post" action={`${base}/defaults`} className="grid max-w-md gap-4">
                <fieldset className="grid gap-2">
                  <legend className="mb-1 text-sm">Ticked on the publish screen when an item is published for the first time.</legend>
                  {accounts.map((account) => (
                    <div key={account.network} className="flex items-center gap-2">
                      <input type="checkbox" id={`social-default-${account.network}`} name={SOCIAL_NETWORKS_FIELD} value={account.network} defaultChecked={account.postByDefault} className="size-4 accent-primary" />
                      <Label htmlFor={`social-default-${account.network}`}>{`${POST_NETWORK_NAMES[account.network]} (${account.name})`}</Label>
                    </div>
                  ))}
                </fieldset>
                <Button type="submit" variant="secondary" className="justify-self-start">
                  Save default networks
                </Button>
              </form>
            </SectionCard>
          ) : null}

          <div id="social-log" className="scroll-mt-6">
            <SectionCard title="Social log">
              {socialLog.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing posted yet.</p>
              ) : (
                <ul className="grid gap-4 text-sm">
                  {socialLog.map((entry) => (
                    <li key={entry.id} className="grid gap-1 border-b pb-3 last:border-b-0">
                      <p>
                        <span className="font-medium">{entry.itemTitle}</span>
                        {`, ${entry.scheduled ? "goes " : ""}${formatSiteDateTime(entry.sendAt)} (UK time)${entry.sentBy ? ` by ${entry.sentBy}` : ""}`}
                      </p>
                      {entry.scheduled ? (
                        <p>
                          <Link href={`${base}/posts/${entry.id}`} className="underline underline-offset-4">
                            {`Change or cancel the post for ${entry.itemTitle}`}
                          </Link>
                        </p>
                      ) : null}
                      {entry.link ? <p className="break-all text-muted-foreground">{`Links to ${entry.link}`}</p> : null}
                      <ul className="grid gap-1">
                        {entry.targets.map((target) => (
                          <li key={target.network} className="flex flex-wrap items-center gap-2">
                            <span>{`${POST_NETWORK_NAMES[target.network]}:`}</span>
                            {target.status === "sent" ? (
                              target.externalUrl ? (
                                <a href={target.externalUrl} className="underline underline-offset-4">
                                  {`Posted (view on ${POST_NETWORK_NAMES[target.network]})`}
                                </a>
                              ) : (
                                <span>{target.network === "tiktok" ? "Posted. TikTok shows it on the profile once it has processed it." : "Posted"}</span>
                              )
                            ) : target.status === "failed" ? (
                              <>
                                <Badge variant="destructive">Failed</Badge>
                                <span>{target.failure}</span>
                              </>
                            ) : (
                              <span>{target.status === "waiting" ? "Scheduled" : `Cancelled${target.failure ? `: ${target.failure}` : ""}`}</span>
                            )}
                            {target.status === "sent" && target.network !== "instagram" ? (
                              <span className="text-muted-foreground">{`${target.visits.toLocaleString("en-GB")} ${target.visits === 1 ? "visit" : "visits"} to the Site from this post`}</span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      </FormChecks>
    </>
  );
}
