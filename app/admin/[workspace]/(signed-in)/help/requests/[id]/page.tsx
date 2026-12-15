import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { TextAreaField } from "@/admin/components/text-area-field";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { getDb } from "@/db/client";
import { HELP_MESSAGE_MAX } from "@/support/help";
import { helpSubject, ownHelpRequest } from "@/support/help-inbox";
import { HelpConversation } from "@/support/help-conversation";
import { HelpStatusBadge } from "@/support/help-status-badge";

type Props = { params: Promise<{ workspace: string; id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Help request", await searchParams) };
}

/** One of a Staff member's help requests (#276), with Band CMS's replies, and a way to answer. Owners see every one in the Workspace. */
export default async function OwnHelpRequestPage({ params, searchParams }: Props) {
  const { workspace: slug, id } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const detail = await ownHelpRequest(getDb(), staff, id);
  if (!detail) notFound();
  const problems = problemsFromQuery(query);
  const { request } = detail;

  return (
    <>
      <PageHeader title={helpSubject(request.message)} back={{ href: adminPath(slug, "/help#requests"), label: "Get help" }}>
        <HelpStatusBadge status={request.status} />
      </PageHeader>
      {query.sent ? <Notice className="mb-6 max-w-2xl">Sent to Band CMS.</Notice> : null}
      <div className="grid max-w-2xl gap-6">
        <SectionCard title="Conversation">
          <HelpConversation first={{ authorName: detail.staff?.name ?? "Former Staff", body: request.message, createdAt: request.createdAt }} messages={detail.messages} />
        </SectionCard>
        <FormChecks idPrefix="help" problems={problems}>
          <SectionCard title="Answer">
            <form method="post" action={adminPath(slug, `/help/requests/${request.id}/reply`)} noValidate className="grid gap-4">
              <TextAreaField
                id="help-message"
                name="message"
                label="Your answer"
                hint={request.status === "closed" ? "This request is closed. Answering opens it again." : "You can also reply to our email."}
                maxLength={HELP_MESSAGE_MAX}
                rows={5}
                required
                error={problems.find((p) => p.field === "message")?.message ?? null}
              />
              <Button type="submit" className="justify-self-start">
                Send to Band CMS
              </Button>
            </form>
          </SectionCard>
        </FormChecks>
      </div>
    </>
  );
}
