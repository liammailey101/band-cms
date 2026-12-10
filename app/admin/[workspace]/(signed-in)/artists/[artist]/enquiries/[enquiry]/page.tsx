import type { Metadata } from "next";
import Link from "next/link";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Alert, AlertDescription } from "@/admin/ui/alert";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { findEnquiry } from "@/forms/enquiries";

type Props = {
  params: Promise<{ workspace: string; artist: string; enquiry: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Enquiry" };

/** One enquiry: every answer as the visitor sent it, a way to reply, and delete. */
export default async function EnquiryScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, enquiry: enquiryId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const enquiry = await findEnquiry(getDb(), staff, artistId, enquiryId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${enquiry.artistId}/enquiries`);
  const base = `${list}/${enquiry.id}`;
  const subject = encodeURIComponent(`Re: ${enquiry.formName}`);

  return (
    <>
      <PageHeader title={`${enquiry.formName} from ${enquiry.replyTo}`} back={{ href: list, label: "Enquiries" }}>
        Sent {formatSiteDateTime(enquiry.createdAt)} (UK time) from {enquiry.siteName}.
      </PageHeader>
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      {enquiry.emailStatus === "failed" ? (
        <Alert variant="destructive" className="mb-6">
          <AlertDescription>{`This enquiry could not be emailed to ${enquiry.sentTo}. Reply from here.`}</AlertDescription>
        </Alert>
      ) : null}
      <dl className="mb-8 grid max-w-2xl grid-cols-1 gap-y-4 text-sm sm:grid-cols-[minmax(10rem,auto)_1fr] sm:gap-x-6">
        <dt className="font-medium">Email address</dt>
        <dd>{enquiry.replyTo}</dd>
        {enquiry.answers.map((answer, index) => (
          <div key={index} className="contents">
            <dt className="font-medium">{answer.label}</dt>
            <dd className="whitespace-pre-wrap break-words">{answer.value || <span className="text-muted-foreground">No answer</span>}</dd>
          </div>
        ))}
        <dt className="font-medium">Emailed to</dt>
        <dd>{enquiry.sentTo}</dd>
      </dl>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <a href={`mailto:${encodeURIComponent(enquiry.replyTo)}?subject=${subject}`}>Reply by email</a>
        </Button>
        <Button asChild variant="destructive-outline">
          <Link href={`${base}/delete`}>Delete this enquiry…</Link>
        </Button>
      </div>
    </>
  );
}
