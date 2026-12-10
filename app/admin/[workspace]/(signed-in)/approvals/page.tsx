import type { Metadata } from "next";
import Link from "next/link";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { CONTENT_TYPES } from "@/admin/content-types";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/admin/ui/card";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { workspaceErrorMessage } from "@/admin/workspace-error";
import { approvalQueue } from "@/content/approvals";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ error?: string; field?: string; approval?: string; approved?: string; sentBack?: string }>;
};

export const metadata: Metadata = { title: "Approvals" };

/**
 * The Approval queue: Artist contributors' Drafts waiting for Staff, oldest
 * first, across every Artist this Staff member may approve for (owners, and
 * Editors of the Artist). Each is approved (it goes live) or sent back with a note.
 */
export default async function ApprovalsScreen({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const queue = await approvalQueue(getDb(), staff);
  const error = workspaceErrorMessage(query.error);
  const noteError = error && query.field === "note" ? error : null;

  return (
    <>
      <PageHeader title="Approvals" />
      {query.approved ? <Notice className="mb-6">Approved. It is live on every Site of the Artist.</Notice> : null}
      {query.sentBack ? <Notice className="mb-6">Sent back with your note. It stays a Draft until it is submitted again.</Notice> : null}
      {noteError ? null : <FormError message={error} className="mb-6" />}

      {queue.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing is waiting for Approval.</p>
      ) : (
        <ul className="grid gap-4" aria-label="Waiting for Approval">
          {queue.map((item) => {
            const type = CONTENT_TYPES[item.contentType];
            const href = adminPath(slug, `/artists/${item.artistId}/${type.section}/${item.itemId}`);
            const base = adminPath(slug, `/approvals/${item.id}`);
            const noteId = `note-${item.id}`;
            const invalid = noteError && query.approval === item.id ? noteError : null;
            return (
              <li key={item.id} id={`approval-${item.id}`}>
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <h2 className="text-base">
                        <Link href={href} className="underline underline-offset-4">
                          {item.name}
                        </Link>
                      </h2>
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">
                      {`${type.item} for ${item.artistName}. ${item.live ? "Changes to a live item" : "New, not live yet"}. Submitted ${formatSiteDateTime(item.submittedAt)} (UK time)${item.submitterEmail ? ` by ${item.submitterEmail}` : ""}.`}
                    </p>
                  </CardHeader>
                  <CardContent className="grid gap-4">
                    <form method="post" action={`${base}/approve`}>
                      <Button type="submit">
                        Approve and publish<span className="sr-only">{` ${item.name}`}</span>
                      </Button>
                    </form>
                    <form method="post" action={`${base}/send-back`} className="grid max-w-xl gap-2">
                      <Label htmlFor={noteId}>What needs changing</Label>
                      <Textarea
                        id={noteId}
                        name="note"
                        required
                        maxLength={2000}
                        aria-invalid={invalid ? true : undefined}
                        aria-describedby={invalid ? `${noteId}-error` : undefined}
                        autoFocus={!!invalid}
                      />
                      {invalid ? (
                        <p id={`${noteId}-error`} className="text-sm font-medium text-destructive">
                          {invalid}
                        </p>
                      ) : null}
                      <Button type="submit" variant="outline" className="justify-self-start">
                        Send back<span className="sr-only">{` ${item.name}`}</span>
                      </Button>
                    </form>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
