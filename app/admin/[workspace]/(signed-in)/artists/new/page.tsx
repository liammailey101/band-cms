import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireOwner } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add an Artist", await searchParams) };
}

/** Add an Artist to the Workspace by name; its screen opens next, to give it Sites. Workspace owners only. */
export default async function NewArtistScreen({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const problems = problemsFromQuery(await searchParams);
  await requireOwner(slug);

  return (
    <>
      <PageHeader title="Add an Artist" back={{ href: adminPath(slug), label: "Artists" }}>
        A solo act or a band. You give it Sites next.
      </PageHeader>
      <FormChecks idPrefix="artist" problems={problems}>
        <form method="post" action={adminPath(slug, "/artists")} noValidate className="grid max-w-md gap-4">
          <Field id="artist-name" label="Name" name="name" error={problems.find((p) => p.field === "name")?.message} summarised />
          <Button type="submit" className="justify-self-start">
            Add Artist
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
