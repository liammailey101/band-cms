import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { TextAreaField } from "@/admin/components/text-area-field";
import { Button } from "@/admin/ui/button";
import { PLAN_NAMES, isPlan } from "@/billing/pricing";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { platformErrorMessage } from "@/platform/platform-error";
import { requirePlatformStaff } from "@/platform/request-context";
import { platformDomain } from "@/routing/platform-domain";
import { HELP_MESSAGE_MAX } from "@/support/help";
import { helpRequestDetail, helpSubject } from "@/support/help-inbox";
import { HelpConversation } from "@/support/help-conversation";
import { HelpStatusBadge } from "@/support/help-status-badge";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Help request" };

/** One help request (#276): who asked, about what, the conversation, and the reply form. Both Platform roles. */
export default async function HelpRequestPage({ params, searchParams }: Props) {
  await requirePlatformStaff();
  const { id } = await params;
  const query = await searchParams;
  const detail = await helpRequestDetail(getDb(), id);
  if (!detail) notFound();
  const { request, workspace, site, artistName } = detail;
  const asker = detail.staff;
  const error = platformErrorMessage(query.error);
  const notice = query.replied === "closed" ? "Reply sent, and the request closed." : query.replied ? "Reply sent. It now waits on the customer." : query.unsent ? "Reply kept, but not emailed: whoever asked is no longer Staff of the Workspace." : query.status === "closed" ? "Request closed." : query.status === "new" ? "Request opened again." : null;

  return (
    <>
      <PageHeader title={helpSubject(request.message)} back={{ href: "/help-requests", label: "Help requests" }}>
        <span className="flex flex-wrap items-center gap-2">
          <HelpStatusBadge status={request.status} />
          {request.priority ? "Priority support (Pro)" : "Standard support"}
          {detail.replyDue ? ` · reply due ${formatSiteDateTime(detail.replyDue)}` : ""}
        </span>
      </PageHeader>
      {notice ? <Notice className="mb-6 max-w-3xl">{notice}</Notice> : null}
      <div className="grid max-w-3xl gap-6">
        <SectionCard title="About">
          <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
            <dt className="text-muted-foreground">Workspace</dt>
            <dd>
              <Link href={`/workspaces/${workspace.id}`} className="underline underline-offset-4">
                {workspace.name}
              </Link>
            </dd>
            <dt className="text-muted-foreground">From</dt>
            <dd>{asker ? `${asker.name} (${asker.email})` : "Someone no longer Staff of the Workspace"}</dd>
            <dt className="text-muted-foreground">Site</dt>
            <dd>{site ? `${artistName}: ${site.name}${request.plan ? ` (${isPlan(request.plan) ? PLAN_NAMES[request.plan] : request.plan})` : ""}` : "None, or more than one"}</dd>
            <dt className="text-muted-foreground">Asked from</dt>
            <dd className="break-all">{request.page ? `admin.${platformDomain()}${request.page}` : "Not known"}</dd>
          </dl>
        </SectionCard>

        <SectionCard title="Conversation">
          <HelpConversation first={{ authorName: asker?.name ?? "Former Staff", body: request.message, createdAt: request.createdAt }} messages={detail.messages} />
        </SectionCard>

        <div id="reply" className="scroll-mt-20">
          <SectionCard title="Reply">
            <form method="post" action={`/help-requests/${request.id}/reply`} className="grid gap-4">
              <FormError message={query.field ? null : error} />
              <TextAreaField
                id="reply-body"
                name="body"
                label="Your reply"
                hint={asker ? `Emailed to ${asker.email}. Their email reply comes back here.` : "Whoever asked is no longer Staff of the Workspace, so it can't be emailed."}
                maxLength={HELP_MESSAGE_MAX}
                rows={6}
                required
                focusOnError
                error={query.field === "body" ? error : null}
              />
              <div className="flex flex-wrap gap-3">
                <Button type="submit">Send and wait for the customer</Button>
                <Button type="submit" variant="outline" name="close" value="yes">
                  Send and close
                </Button>
              </div>
            </form>
          </SectionCard>
        </div>

        <form method="post" action={`/help-requests/${request.id}/status`}>
          <input type="hidden" name="status" value={request.status === "closed" ? "new" : "closed"} />
          <Button type="submit" variant="outline">
            {request.status === "closed" ? "Open again" : "Close without replying"}
          </Button>
        </form>
      </div>
    </>
  );
}
