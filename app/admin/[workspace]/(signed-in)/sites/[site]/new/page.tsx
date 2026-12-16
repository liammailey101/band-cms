import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { siteForDesign } from "@/page-builder/page-builder";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("New Page", await searchParams) };
}

/** Start a Page on a Site by its title and address; the builder opens next. Designers of the Site's Artist and owners only. */
export default async function NewPageScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const problems = problemsFromQuery(await searchParams);
  const errorOn = (name: string) => problems.find((p) => p.field === name)?.message ?? null;
  const { staff } = await requireStaff(slug);
  const site = await siteForDesign(getDb(), staff, siteId).catch(notFoundOnRefusal);

  return (
    <>
      <PageHeader title={`New Page on ${site.name}`}>It starts as a Draft: build it, then publish it.</PageHeader>
      <FormChecks idPrefix="page" problems={problems}>
        <form method="post" action={adminPath(slug, `/sites/${site.id}/pages`)} noValidate className="grid max-w-xl gap-4">
          <Field id="page-title" label="Title" name="title" check="title" count="title" summarised error={errorOn("title")} />
          <Field id="page-slug" error={errorOn("slug")} summarised label="Address" name="slug" hint="Lower-case letters, numbers and hyphens, such as tour or news/archive." />
          <Button type="submit" className="justify-self-start">
            Create Page
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
