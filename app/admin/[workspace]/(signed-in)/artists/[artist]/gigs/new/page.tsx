import type { Metadata } from "next";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { GIG_FIELDS, gigFormValues } from "@/admin/gig-form";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { gigsArtist } from "@/content/gigs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string }>;
};

export const metadata: Metadata = { title: "Add a Gig" };

/** Add a Gig. It is saved as a Draft, to publish from its own screen. */
export default async function NewGigScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const artist = await gigsArtist(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/gigs`);
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title="Add a Gig" back={{ href: list, label: `${artist.name}: Gigs` }}>
        It is saved as a Draft. Publish it when it is ready to announce.
      </PageHeader>
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${list}/create`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="gig" fields={GIG_FIELDS} values={gigFormValues(null)} invalid={error && query.field ? { field: query.field, message: error } : null} />
        <Button type="submit" className="justify-self-start">
          Save draft
        </Button>
      </form>
    </>
  );
}
