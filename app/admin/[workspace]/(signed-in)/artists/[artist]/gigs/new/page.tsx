import type { Metadata } from "next";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { GIG_FIELDS, gigFormValues } from "@/admin/gig-form";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { gigsArtist } from "@/content/gigs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add a Gig", await searchParams) };
}

/** Add a Gig. It is saved as a Draft, to publish from its own screen. */
export default async function NewGigScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const artist = await gigsArtist(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/gigs`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title="Add a Gig" back={{ href: list, label: `${artist.name}: Gigs` }}>
        It is saved as a Draft. Publish it when it is ready to announce.
      </PageHeader>
      <FormChecks idPrefix="gig" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="gig" fields={GIG_FIELDS} values={gigFormValues(null)} problems={problems} />
          <Button type="submit" className="justify-self-start">
            Save draft
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
