import type { Metadata } from "next";
import Link from "next/link";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { findFan } from "@/fans/fan-data";

type Props = {
  params: Promise<{ workspace: string; artist: string; fan: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Fan" };

/** One Fan: their account and consent record, and what to do when they ask to see or delete their data. */
export default async function FanScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, fan: fanId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const fan = await findFan(getDb(), staff, artistId, fanId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${fan.artistId}/fans`);
  const base = `${list}/${fan.id}`;

  return (
    <>
      <PageHeader title={fan.email} back={{ href: list, label: "Fans" }}>
        Member number {fan.memberNumber}.
      </PageHeader>
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      <dl className="mb-8 grid max-w-xl grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="font-medium">Joined</dt>
        <dd>{formatSiteDateTime(fan.createdAt)} (UK time)</dd>
        <dt className="font-medium">Last signed in</dt>
        <dd>{fan.lastSignedInAt ? `${formatSiteDateTime(fan.lastSignedInAt)} (UK time)` : "Never"}</dd>
        <dt className="font-medium">Email sign-up</dt>
        <dd>{fan.newsletterOptIn && fan.newsletterConsentAt ? `Agreed ${formatSiteDateTime(fan.newsletterConsentAt)} (UK time)` : "Not agreed"}</dd>
      </dl>
      <h2 className="mb-2 text-lg">When this Fan asks about their data</h2>
      <p className="mb-4 max-w-prose text-sm text-muted-foreground">
        Download everything held about them to send to them, or delete them and their personal data. Both are recorded on the Fans screen.
      </p>
      <div className="flex flex-wrap gap-3">
        <form method="post" action={`${base}/export`}>
          <Button type="submit" variant="outline">
            Download their data (JSON)
          </Button>
        </form>
        <Button asChild variant="destructive-outline">
          <Link href={`${base}/delete`}>Delete this Fan…</Link>
        </Button>
      </div>
    </>
  );
}
