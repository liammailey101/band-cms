import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { ROLE_NAMES } from "@/admin/permissions";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { PLAN_NAMES } from "@/billing/pricing";
import { formatSiteDate, formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { PlatformLogTable } from "@/platform/components/platform-log-table";
import { billText, WorkspaceStatusBadge } from "@/platform/components/workspace-status-badge";
import { listPlatformLog } from "@/platform/platform-log";
import { requirePlatformStaff } from "@/platform/request-context";
import { workspaceDetail } from "@/platform/workspaces";
import { pendingOwnerInvitations } from "@/platform/workspace-invitations";
import { platformErrorMessage } from "@/platform/platform-error";
import { Field, FIELD_GROUP } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { TextAreaField } from "@/admin/components/text-area-field";
import { MOST_FREE_BUILDS_AT_ONCE } from "@/platform/free-builds";
import { deletedOn } from "@/billing/closing";
import { supportAccessOf } from "@/platform/support-access";
import { VIEW_AS_MINUTES } from "@/platform/view-as";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Workspace" };

const LOG_SHOWN = 20;

/** One Workspace: its Artists and Sites, Staff, billing, AI creator use, help requests and Platform log. Both Platform roles. */
export default async function WorkspacePage({ params, searchParams }: Props) {
  const me = await requirePlatformStaff();
  const { id } = await params;
  const query = await searchParams;
  const db = getDb();
  const detail = await workspaceDetail(db, id);
  if (!detail) notFound();
  const { workspace, billing, ai } = detail;
  const [logEntries, invitations, access] = await Promise.all([listPlatformLog(db, { workspaceId: workspace.id }, { page: 1, size: LOG_SHOWN }), pendingOwnerInvitations(db, workspace.id), supportAccessOf(db, workspace.id)]);
  const error = platformErrorMessage(query.error);
  // Each form shows only its own refusals: free builds (`form=ai`), suspension (`form=standing`), closing, View as, else invitations.
  const aiError = query.form === "ai" ? error : null;
  const aiPauseError = query.form === "ai-pause" ? error : null;
  const standingError = query.form === "standing" ? error : null;
  const closingError = query.form === "closing" ? error : null;
  const viewAsError = query.form === "view-as" ? error : null;
  const inviteError = query.form ? null : error;
  // Download refusals are shown by the export form itself.
  const notice = query.created ? "Workspace created. Its owner has been emailed an invitation." : query.invited ? "Invitation sent." : query.resent ? "Invitation sent again, with a new link." : query.cancelled ? "Invitation cancelled." : query.given ? "Free builds given. The Workspace's owners can see them and your reason." : query.suspended ? "Workspace suspended. Its Sites show a temporarily unavailable page within a few seconds." : query.lifted ? "Suspension lifted. Its Sites are available again within a few seconds." : query.closed ? "Workspace closed. Its owners have been emailed." : query.reopened ? "Workspace reopened. Its Sites are available again within a few seconds." : query["ai-paused"] ? "AI site creator paused for this Workspace." : query["ai-running"] ? "AI site creator running again for this Workspace." : null;

  return (
    <>
      <PageHeader title={workspace.name} back={{ href: "/workspaces", label: "Workspaces" }}>
        <span className="flex flex-wrap items-center gap-2">
          <WorkspaceStatusBadge status={workspace.status} />
          {`admin.${platformDomain()}/${workspace.slug} · since ${formatSiteDate(workspace.createdAt)}`}
        </span>
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <div className="grid gap-6">
        <SectionCard title="Artists and Sites">
          {detail.artists.length === 0 ? (
            <p>No Artists yet.</p>
          ) : (
            <Table>
              <TableCaption className="sr-only">Artists and Sites</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Artist</TableHead>
                  <TableHead scope="col">Site</TableHead>
                  <TableHead scope="col">Address</TableHead>
                  <TableHead scope="col">Plan</TableHead>
                  <TableHead scope="col">Free until</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.artists.flatMap((artist) =>
                  artist.sites.length === 0
                    ? [
                        <TableRow key={artist.id}>
                          <TableCell>{artist.name}</TableCell>
                          <TableCell colSpan={4}>No Sites yet</TableCell>
                        </TableRow>,
                      ]
                    : artist.sites.map((site) => (
                        <TableRow key={site.id}>
                          <TableCell>{artist.name}</TableCell>
                          <TableCell>
                            {me.role === "owner" ? (
                              <Link href={`/workspaces/${workspace.id}/sites/${site.id}`} className="font-medium underline underline-offset-4">
                                {site.name}
                              </Link>
                            ) : (
                              site.name
                            )}
                          </TableCell>
                          <TableCell>{`${site.subdomain}.${platformDomain()}`}</TableCell>
                          <TableCell>{PLAN_NAMES[site.plan]}</TableCell>
                          <TableCell>{site.freeUntil ? formatSiteDate(site.freeUntil) : "Billed"}</TableCell>
                        </TableRow>
                      )),
                )}
              </TableBody>
            </Table>
          )}
        </SectionCard>

        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="Billing">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
              <dt className="text-muted-foreground">Monthly bill (ex-VAT)</dt>
              <dd>{billText(billing.monthlyBill)}</dd>
              <dt className="text-muted-foreground">Billed</dt>
              <dd>{billing.interval === "year" ? "Yearly" : "Monthly"}</dd>
              <dt className="text-muted-foreground">Sites</dt>
              <dd>{`${billing.sitesByPlan.standard} Standard, ${billing.sitesByPlan.plus} Plus, ${billing.sitesByPlan.pro} Pro (${billing.freeSites} free)`}</dd>
              <dt className="text-muted-foreground">Payment details</dt>
              <dd>{billing.hasPaymentDetails ? "Added" : "Not added yet"}</dd>
              <dt className="text-muted-foreground">Stripe status</dt>
              <dd>{billing.status ?? "None yet"}</dd>
            </dl>
            {billing.stripeCustomerId ? (
              <p>
                <a href={`https://dashboard.stripe.com/customers/${billing.stripeCustomerId}`} className="underline underline-offset-4" target="_blank" rel="noreferrer">
                  Open in Stripe<span className="sr-only"> (opens in a new tab)</span>
                </a>
              </p>
            ) : null}
          </SectionCard>

          <div id="ai" className="scroll-mt-20">
            <SectionCard title="AI site creator">
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
                <dt className="text-muted-foreground">Creator bought</dt>
                <dd>{ai.creatorsPaid}</dd>
                <dt className="text-muted-foreground">Creator given free</dt>
                <dd>{ai.creatorsFree}</dd>
                <dt className="text-muted-foreground">Free builds left</dt>
                <dd>{ai.freeCreatorsLeft}</dd>
                <dt className="text-muted-foreground">Step packs bought</dt>
                <dd>{ai.stepPacksPaid}</dd>
                <dt className="text-muted-foreground">Step packs given free</dt>
                <dd>{ai.stepPacksFree}</dd>
                <dt className="text-muted-foreground">AI steps this month</dt>
                <dd>{ai.stepsThisMonth}</dd>
              </dl>
              {me.role === "owner" ? (
                <form method="post" action={`/workspaces/${workspace.id}/free-builds`} className="grid gap-4 border-t pt-4">
                  <h3 className="font-semibold">Give free builds</h3>
                  <FormError message={query.field ? null : aiError} />
                  <Field
                    id="free-count"
                    name="count"
                    label="How many"
                    hint="Its owners use each on a Site of their choosing, instead of paying for the creator."
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MOST_FREE_BUILDS_AT_ONCE}
                    required
                    defaultValue={query.count ?? ""}
                    className="w-24"
                    error={query.field === "count" ? aiError : null}
                  />
                  <TextAreaField id="free-reason" name="reason" label="Reason" hint="The Workspace's owners see this." maxLength={500} rows={2} required focusOnError error={query.field === "reason" ? aiError : null} />
                  <div>
                    <Button type="submit">Give free builds</Button>
                  </div>
                </form>
              ) : null}
              {me.role === "owner" ? (
                <form method="post" action={`/workspaces/${workspace.id}/ai-pause`} className="grid gap-4 border-t pt-4">
                  <h3 className="font-semibold">{workspace.aiPausedAt ? `Paused since ${formatSiteDate(workspace.aiPausedAt)}` : "Pause the AI site creator"}</h3>
                  <p className="text-sm text-muted-foreground">
                    {workspace.aiPausedAt ? "Its Designers can't start briefs, mixes or steps until it runs again." : "Its Designers see that it is paused and can't start briefs, mixes or steps. Nothing they made changes."}
                  </p>
                  <FormError message={query.field ? null : aiPauseError} />
                  <input type="hidden" name="paused" value={workspace.aiPausedAt ? "no" : "yes"} />
                  <TextAreaField id="ai-pause-reason" name="reason" label="Reason" hint="The Workspace's owners see this." maxLength={500} rows={2} required focusOnError error={query.field === "reason" ? aiPauseError : null} />
                  <div>
                    <Button type="submit" variant={workspace.aiPausedAt ? "default" : "destructive-outline"}>
                      {workspace.aiPausedAt ? "Let it run again" : "Pause for this Workspace"}
                    </Button>
                  </div>
                </form>
              ) : null}
            </SectionCard>
          </div>
        </div>

        <SectionCard title="Staff">
          <Table>
            <TableCaption className="sr-only">Staff</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Name</TableHead>
                <TableHead scope="col">Email</TableHead>
                <TableHead scope="col">Roles</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.staff.map((person) => (
                <TableRow key={person.id}>
                  <TableCell className="font-medium">{person.name}</TableCell>
                  <TableCell>{person.email}</TableCell>
                  <TableCell className="whitespace-normal">
                    {person.isOwner ? ROLE_NAMES.owner : person.roles.length > 0 ? person.roles.map((r) => `${ROLE_NAMES[r.role]} of ${r.artistName}`).join(", ") : "No Artists yet"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </SectionCard>

        {me.role === "owner" ? (
          <div id="invitations" className="scroll-mt-20">
            <SectionCard title="Owner invitations">
              <FormError message={query.field ? null : inviteError} />
              {invitations.length === 0 ? (
                <p>Every owner has signed in.</p>
              ) : (
                <ul className="grid gap-3">
                  {invitations.map((invite) => (
                    <li key={invite.id} className="flex flex-wrap items-center gap-3">
                      <span className="min-w-0 flex-1">{`${invite.email}, invited ${formatSiteDate(invite.invitedAt!)}, not signed in yet`}</span>
                      <form method="post" action={`/workspaces/${workspace.id}/invitations/${invite.id}/resend`}>
                        <Button type="submit" variant="outline" size="sm" aria-label={`Send again: ${invite.email}`}>
                          Send again
                        </Button>
                      </form>
                      {query.confirm === invite.id ? (
                        <form method="post" action={`/workspaces/${workspace.id}/invitations/${invite.id}/cancel`} className="flex items-center gap-3">
                          <Button type="submit" variant="destructive" size="sm" autoFocus aria-label={`Yes, cancel invitation: ${invite.email}`}>
                            Yes, cancel invitation
                          </Button>
                          <Link href={`/workspaces/${workspace.id}#invitations`} className="underline underline-offset-4">
                            Keep it
                          </Link>
                        </form>
                      ) : (
                        <Button asChild variant="destructive-outline" size="sm">
                          <Link href={`/workspaces/${workspace.id}?confirm=${invite.id}#invitations`} aria-label={`Cancel invitation: ${invite.email}`}>
                            Cancel invitation
                          </Link>
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <form method="post" action={`/workspaces/${workspace.id}/invite`} className="grid gap-4 border-t pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <Field id="invite-ownerName" name="ownerName" label="Owner's name" maxLength={200} autoComplete="off" error={query.field === "ownerName" ? inviteError : null} />
                <Field id="invite-ownerEmail" name="ownerEmail" label="Owner's email address" type="email" required autoComplete="off" error={query.field === "ownerEmail" ? inviteError : null} />
                <Button type="submit">Invite an owner</Button>
              </form>
            </SectionCard>
          </div>
        ) : null}

        {!workspace.closedAt ? (
          <div id="view-as" className="scroll-mt-20">
            <SectionCard title="View as">
              <p>
                {access
                  ? `Support access given by ${access.givenByName ?? "an owner"} until ${formatSiteDate(access.expiresAt)}. View as shows this Workspace's admin as an owner sees it, read-only, for ${VIEW_AS_MINUTES} minutes. Its owners see that you looked.`
                  : "No Support access: an owner gives it on Get help, for 7 days."}
              </p>
              {access ? (
                <form method="post" action={`/workspaces/${workspace.id}/view-as`} className="mt-4">
                  <FormError message={viewAsError} />
                  <Button type="submit">View as an owner</Button>
                </form>
              ) : me.role === "owner" ? (
                <form method="post" action={`/workspaces/${workspace.id}/view-as`} className="mt-4 grid gap-4 border-t pt-4">
                  <h3 className="font-semibold">Emergency View as</h3>
                  <FormError message={query.field ? null : viewAsError} />
                  <input type="hidden" name="emergency" value="yes" />
                  <TextAreaField
                    id="view-as-reason"
                    name="reason"
                    label="Reason"
                    hint="Only without Support access, when it can't wait. The Workspace's owners are emailed at once with this reason."
                    maxLength={500}
                    rows={2}
                    required
                    focusOnError
                    error={query.field === "reason" ? viewAsError : null}
                  />
                  <Button type="submit" variant="destructive-outline" className="justify-self-start">
                    View as in an emergency
                  </Button>
                </form>
              ) : (
                <FormError message={viewAsError} />
              )}
            </SectionCard>
          </div>
        ) : null}

        {me.role === "owner" && !workspace.closedAt ? (
          <div id="standing" className="scroll-mt-20">
            <SectionCard title="Suspension">
              <p>
                {workspace.suspendedFor === "payment"
                  ? `Suspended for non-payment since ${formatSiteDate(workspace.suspendedAt!)}. It lifts by itself once it pays.`
                  : workspace.suspendedFor === "by-hand"
                    ? `Suspended by Band CMS since ${formatSiteDate(workspace.suspendedAt!)}. Only a Platform owner can lift it.`
                    : "Not suspended. Suspending it makes its Sites show a temporarily unavailable page and stops changes in its admin; its Staff can still sign in, pay and export. Nothing is deleted."}
              </p>
              <form method="post" action={`/workspaces/${workspace.id}/${workspace.suspendedFor ? "lift" : "suspend"}`} className="grid gap-4">
                <FormError message={query.field ? null : standingError} />
                <TextAreaField
                  id="standing-reason"
                  name="reason"
                  label="Reason"
                  hint={workspace.suspendedFor === "payment" ? "The Workspace's owners see this. If it still owes money, the next daily check suspends it again." : "The Workspace's owners see this."}
                  maxLength={500}
                  rows={2}
                  required
                  focusOnError
                  error={query.field === "reason" ? standingError : null}
                />
                <div className="flex flex-wrap gap-3">
                  {workspace.suspendedFor ? (
                    <Button type="submit">Lift suspension</Button>
                  ) : (
                    <Button type="submit" variant="destructive">
                      Suspend Workspace
                    </Button>
                  )}
                  {workspace.suspendedFor === "payment" ? (
                    <Button type="submit" variant="destructive-outline" formAction={`/workspaces/${workspace.id}/suspend`}>
                      Keep suspended by hand
                    </Button>
                  ) : null}
                </div>
              </form>
            </SectionCard>
          </div>
        ) : null}

        {me.role === "owner" ? (
          <div id="closing" className="scroll-mt-20">
            <SectionCard title={workspace.closedAt ? "Closed" : "Close Workspace"}>
              {workspace.closedAt ? (
                <>
                  <p>{`Closed on ${formatSiteDate(workspace.closedAt)}. Everything in it, Fans and media included, is deleted for good on ${formatSiteDate(deletedOn(workspace.closedAt))} unless it is reopened.`}</p>
                  {detail.artists.length > 0 ? (
                    <form method="post" className="grid gap-3 border-t pt-4">
                      <h3 className="font-semibold">Artist exports for the customer</h3>
                      <FormError message={query.form === "export" && !query.field ? error : null} />
                      <TextAreaField
                        id="export-reason"
                        name="reason"
                        label="Why you're downloading it"
                        hint="The Workspace's owners are emailed this. Each export holds the Artist's Content and media, not its Fans."
                        maxLength={500}
                        rows={2}
                        required
                        focusOnError
                        error={query.form === "export" && query.field === "reason" ? error : null}
                      />
                      <div className="flex flex-wrap gap-3">
                        {detail.artists.map((artist) => (
                          <Button key={artist.id} type="submit" variant="outline" size="sm" formAction={`/workspaces/${workspace.id}/artists/${artist.id}/export`}>
                            {`Download ${artist.name}`}
                          </Button>
                        ))}
                      </div>
                    </form>
                  ) : null}
                </>
              ) : (
                <p>Closing takes its Sites offline at once and shuts its admin. Billing stops at the end of the period paid for. For 90 days you can reopen it or download its Artists&apos; exports; then everything in it is deleted for good.</p>
              )}
              <form method="post" action={`/workspaces/${workspace.id}/${workspace.closedAt ? "reopen" : "close"}`} className="grid gap-4">
                <FormError message={query.field ? null : closingError} />
                <TextAreaField id="closing-reason" name="reason" label="Reason" hint="The Workspace's owners see this." maxLength={500} rows={2} required focusOnError error={query.field === "reason" ? closingError : null} />
                {workspace.closedAt ? null : (
                  <div data-invalid={query.field === "understood" && closingError ? "" : undefined} className={FIELD_GROUP}>
                    {query.field === "understood" && closingError ? (
                      <p id="closing-understood-error" className="text-sm font-medium text-destructive">
                        {closingError}
                      </p>
                    ) : null}
                    <div className="flex items-center gap-2">
                      <input
                        id="closing-understood"
                        name="understood"
                        value="yes"
                        type="checkbox"
                        required
                        className="size-4 accent-primary"
                        aria-describedby={query.field === "understood" && closingError ? "closing-understood-error" : undefined}
                        aria-invalid={query.field === "understood" && closingError ? true : undefined}
                        autoFocus={query.field === "understood" && !!closingError}
                      />
                      <Label htmlFor="closing-understood">I understand its Sites go offline now and everything in it is deleted after 90 days</Label>
                    </div>
                  </div>
                )}
                <div>
                  {workspace.closedAt ? (
                    <Button type="submit">Reopen Workspace</Button>
                  ) : (
                    <Button type="submit" variant="destructive">
                      Close Workspace
                    </Button>
                  )}
                </div>
              </form>
            </SectionCard>
          </div>
        ) : null}

        <SectionCard title="Recent help requests">
          {detail.helpRequests.length === 0 ? (
            <p>None.</p>
          ) : (
            <ul className="grid gap-3">
              {detail.helpRequests.map((help) => (
                <li key={help.id} className="grid gap-1 border-b pb-3 last:border-b-0">
                  <span className="text-xs text-muted-foreground">
                    <time dateTime={help.createdAt.toISOString()}>{formatSiteDateTime(help.createdAt)}</time>
                    {` · ${help.staffName ?? "Former Staff"}${help.priority ? " · Priority" : ""}`}
                  </span>
                  <Link href={`/help-requests/${help.id}`} className="line-clamp-2 underline underline-offset-4">
                    {help.message}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Platform log">
          <PlatformLogTable entries={logEntries.items} showWorkspace={false} />
          {logEntries.total > LOG_SHOWN ? (
            <p>
              <Link href={`/log?workspace=${workspace.id}`} className="underline underline-offset-4">{`See all ${logEntries.total} entries`}</Link>
            </p>
          ) : null}
        </SectionCard>
      </div>
    </>
  );
}
