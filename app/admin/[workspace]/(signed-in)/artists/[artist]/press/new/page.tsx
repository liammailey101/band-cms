import type { Metadata } from "next";
import { PRESS_FIELDS, pressFormValues } from "@/admin/artist-forms";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { editableArtistProfile } from "@/content/artist-profile";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add a press quote", await searchParams) };
}

/** Add a press quote. */
export default async function NewPressQuoteScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/press`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title="Add a press quote" back={{ href: list, label: `${artist.name}: Press quotes` }}>
        It shows on every Site that lists press quotes as soon as you save.
      </PageHeader>
      <FormChecks idPrefix="press" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="press" fields={PRESS_FIELDS} values={pressFormValues(null)} problems={problems} />
          <Button type="submit" className="justify-self-start">
            Add quote
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
