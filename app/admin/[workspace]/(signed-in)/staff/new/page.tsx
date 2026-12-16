import type { Metadata } from "next";
import { listArtistsWithSites } from "@/admin/artists";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireOwner } from "@/admin/request-context";
import { RoleFields } from "@/admin/role-fields";
import { Button } from "@/admin/ui/button";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Invite someone", await searchParams) };
}

/** Invite a person into the Workspace with a role on each Artist; they get an emailed sign-in link. Workspace owners only. */
export default async function InviteStaffScreen({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const problems = problemsFromQuery(await searchParams);
  const { workspace } = await requireOwner(slug);
  const artists = (await listArtistsWithSites(getDb(), workspace.id)).items;

  return (
    <>
      <PageHeader title="Invite someone" back={{ href: adminPath(slug, "/staff"), label: "Staff and roles" }}>
        They get an email with a sign-in link that works for 7 days.
      </PageHeader>
      <FormChecks idPrefix="invite" problems={problems}>
        <form method="post" action={adminPath(slug, "/staff/invite")} noValidate className="grid max-w-xl gap-4">
          <Field id="invite-email" label="Email address" type="email" name="email" autoComplete="off" check="email" error={problems.find((p) => p.field === "email")?.message} summarised />
          <Field id="invite-name" label="Name" name="name" autoComplete="off" check="optionalName" count="name" error={problems.find((p) => p.field === "name")?.message} summarised />
          <RoleFields artists={artists} />
          <Button type="submit" className="justify-self-start">
            Send invitation
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
