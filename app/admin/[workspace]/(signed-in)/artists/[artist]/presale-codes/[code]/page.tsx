import { SaveBar } from "@/admin/components/save-bar";
import type { Metadata } from "next";
import Link from "next/link";
import { PRESALE_FIELDS, presaleFormValues } from "@/admin/artist-forms";
import { FormChecks } from "@/admin/components/form-checks";
import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { findPresaleCode, presaleCodeProblems, presaleCodesArtist } from "@/fans/presale-codes";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; code: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string; added?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit presale code", await searchParams) };
}

/** Edit one presale code. */
export default async function PresaleCodeScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, code: codeId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await presaleCodesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const presale = await findPresaleCode(db, staff, artist.id, codeId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/presale-codes`);
  const base = `${list}/${presale.id}`;
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title={presale.title} back={{ href: list, label: `${artist.name}: Presale codes` }} />
      {query.saved || query.added ? <Notice className="mb-6">{query.added ? "Added. Signed-in Fans see it on every Site." : "Saved. Signed-in Fans see it on every Site."}</Notice> : null}
      <NeedsAttentionNotice problems={presaleCodeProblems(presale)} until="saved" className="mb-6" />
      <FormChecks idPrefix="presale" problems={problems}>
        <form method="post" action={`${base}/save`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="presale" fields={PRESALE_FIELDS} values={presaleFormValues(presale)} problems={problems} />
          <SaveBar>
            <Button type="submit">Save</Button>
            <Button asChild variant="destructive-outline">
              <Link href={`${base}/delete`}>Delete…</Link>
            </Button>
          </SaveBar>
        </form>
      </FormChecks>
    </>
  );
}
