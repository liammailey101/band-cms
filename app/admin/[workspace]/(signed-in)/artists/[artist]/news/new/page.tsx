import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { newsArtist } from "@/content/news";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Write a News post", await searchParams) };
}

/** Start a News post from its title; it opens as a Draft to write. */
export default async function NewNewsPostScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const artist = await newsArtist(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/news`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title="Write a News post" back={{ href: list, label: `${artist.name}: News` }}>
        Give it a title to start. It is saved as a Draft until you publish it.
      </PageHeader>
      <FormChecks idPrefix="news" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-xl gap-4">
          <Field id="news-title" label="Title" name="title" check="title" count="title" summarised error={problems.find((p) => p.field === "title")?.message} />
          <Button type="submit" className="justify-self-start">
            Start writing
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
