import type { Metadata } from "next";
import Link from "next/link";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { adminPath, requireStaff } from "@/admin/request-context";
import { shellContext } from "@/admin/shell/shell-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { PLAN_NAMES, isPlan } from "@/billing/pricing";
import { formatSiteDate, formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { SUPPORT_ACCESS_DAYS, supportAccessOf } from "@/platform/support-access";
import { HELP_MESSAGE_MAX, hasPrioritySupport, ownAdminPath, replyPromise, sitesForHelp } from "@/support/help";
import { helpSubject, ownHelpRequests } from "@/support/help-inbox";
import { HelpStatusBadge } from "@/support/help-status-badge";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Get help", await searchParams) };
}

const planName = (plan: string) => (isPlan(plan) ? PLAN_NAMES[plan] : plan.charAt(0).toUpperCase() + plan.slice(1));

/** Get help (issue #218): ask Band CMS support, from any admin screen; the request carries the Workspace, Site, page and Plan. */
export default async function HelpPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const { staff } = await requireStaff(slug);
  const db = getDb();
  // The screen asked from: only an admin path in this Workspace.
  const from = ownAdminPath(slug, query.from ?? "") || adminPath(slug);
  const [sites, context, access, requests] = await Promise.all([sitesForHelp(db, staff), shellContext(db, staff, slug, from), staff.isOwner ? supportAccessOf(db, staff.workspaceId) : null, ownHelpRequests(db, staff)]);
  const chosen = query.site ?? context.artist?.siteId ?? (sites.length === 1 ? sites[0].id : "");
  const messageError = problems.find((p) => p.field === "message")?.message;

  return (
    <>
      <PageHeader title="Get help">Ask the Band CMS team. We reply by email to {staff.email}.</PageHeader>
      {query.sent ? (
        <Notice className="mb-6 max-w-2xl">{`Sent. We'll reply ${replyPromise(query.sent === "priority")}.`}</Notice>
      ) : null}
      {query.access === "withdrawn" ? <Notice className="mb-6 max-w-2xl">Support access withdrawn.</Notice> : null}
      {query.access === "given" && access ? <Notice className="mb-6 max-w-2xl">{`Support access given until ${formatSiteDate(access.expiresAt)}.`}</Notice> : null}
      <FormChecks idPrefix="help" problems={problems}>
        <SectionCard title="What do you need help with?" className="max-w-2xl">
          <p className="mb-4 text-sm text-muted-foreground">
            {`Pro Sites get priority support: a reply ${replyPromise(true)}. Everyone else gets a reply ${replyPromise(false)}.`}
          </p>
          <form method="post" action={adminPath(slug, "/help/send")} noValidate className="grid gap-4">
            <input type="hidden" name="page" value={from} />
            <SelectField
              id="help-site"
              name="site"
              label="Which Site is it about?"
              defaultValue={chosen}
              options={[
                { value: "", label: "None, or more than one" },
                ...sites.map((site) => ({
                  value: site.id,
                  label: `${site.artistName}: ${site.name} (${planName(site.plan)}${hasPrioritySupport(site.plan) ? ", priority support" : ""})`,
                })),
              ]}
              error={problems.find((p) => p.field === "site")?.message}
              summarised
            />
            <div data-invalid={messageError ? "" : undefined} className={FIELD_GROUP}>
              <Label htmlFor="help-message">Your question or problem</Label>
              <p id="help-message-hint" className="text-sm text-muted-foreground">
                Say what you were trying to do and what happened. We'll see which screen you came from.
              </p>
              {messageError ? (
                <p id="help-message-error" className="text-sm font-medium text-destructive">
                  {messageError}
                </p>
              ) : null}
              <Textarea
                id="help-message"
                name="message"
                rows={8}
                maxLength={HELP_MESSAGE_MAX}
                required
                aria-describedby={[messageError ? "help-message-error" : "", "help-message-hint"].filter(Boolean).join(" ")}
                aria-invalid={messageError ? true : undefined}
              />
            </div>
            {staff.isOwner && !access ? (
              <div className="flex items-start gap-2">
                <input type="checkbox" id="help-supportAccess" name="supportAccess" value="yes" aria-describedby="help-supportAccess-hint" className="mt-0.5 size-4 accent-primary" />
                <div className="grid gap-0.5">
                  <Label htmlFor="help-supportAccess">{`Give Band CMS support access for ${SUPPORT_ACCESS_DAYS} days`}</Label>
                  <p id="help-supportAccess-hint" className="text-sm text-muted-foreground">
                    So we can see this Workspace's admin as you do, read-only. You can withdraw it at any time.
                  </p>
                </div>
              </div>
            ) : null}
            <Button type="submit" className="justify-self-start">
              Send to support
            </Button>
          </form>
        </SectionCard>
      </FormChecks>
      {requests.length > 0 ? (
        <div id="requests" className="mt-6 max-w-2xl scroll-mt-20">
          <SectionCard title={staff.isOwner ? "This Workspace's help requests" : "Your help requests"}>
            <ul className="grid gap-3">
              {requests.map((r) => (
                <li key={r.id} className="grid gap-1 border-b pb-3 last:border-b-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <Link href={adminPath(slug, `/help/requests/${r.id}`)} className="font-medium underline underline-offset-4">
                      {helpSubject(r.message)}
                    </Link>
                    <HelpStatusBadge status={r.status} />
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {staff.isOwner ? `${r.staffName ?? "Former Staff"} · ` : ""}
                    <time dateTime={r.createdAt.toISOString()}>{formatSiteDateTime(r.createdAt)}</time>
                    {` · ${r.replies === 1 ? "1 reply" : `${r.replies} replies`} from Band CMS`}
                  </span>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      ) : null}
      {staff.isOwner ? (
        <div id="support-access" className="mt-6 max-w-2xl scroll-mt-20">
          <SectionCard title="Support access">
            <p className="mb-4 text-sm text-muted-foreground">
              {`Support access lets the Band CMS team see this Workspace's admin as an owner does, read-only, for ${SUPPORT_ACCESS_DAYS} days. They can't change anything, and every time they look is listed on Changes by Band CMS.`}
            </p>
            {access ? (
              <>
                <p className="mb-4">{`Given by ${access.givenByName ?? "an owner"} until ${formatSiteDate(access.expiresAt)}.`}</p>
                <div className="flex flex-wrap gap-3">
                  <form method="post" action={adminPath(slug, "/help/support-access/withdraw")}>
                    <Button type="submit" variant="outline">
                      Withdraw Support access
                    </Button>
                  </form>
                  <form method="post" action={adminPath(slug, "/help/support-access/give")}>
                    <Button type="submit" variant="outline">
                      {`Renew for ${SUPPORT_ACCESS_DAYS} days`}
                    </Button>
                  </form>
                </div>
              </>
            ) : (
              <form method="post" action={adminPath(slug, "/help/support-access/give")}>
                <Button type="submit" variant="outline">
                  {`Give Support access for ${SUPPORT_ACCESS_DAYS} days`}
                </Button>
              </form>
            )}
          </SectionCard>
        </div>
      ) : null}
    </>
  );
}
