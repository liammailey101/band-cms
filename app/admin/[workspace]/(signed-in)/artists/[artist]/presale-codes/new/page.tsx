import type { Metadata } from "next";
import { PRESALE_FIELDS, presaleFormValues } from "@/admin/artist-forms";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { getDb } from "@/db/client";
import { presaleCodesArtist } from "@/fans/presale-codes";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add a presale code", await searchParams) };
}

/** Add a presale code. */
export default async function NewPresaleCodeScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await presaleCodesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/presale-codes`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title="Add a presale code" back={{ href: list, label: `${artist.name}: Presale codes` }}>
        Signed-in Fans see it on every Site with the Presale codes Component as soon as you save. Nobody else does.
      </PageHeader>
      <FormChecks idPrefix="presale" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="presale" fields={PRESALE_FIELDS} values={presaleFormValues(null)} problems={problems} />
          <Button type="submit" className="justify-self-start">
            Add presale code
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
