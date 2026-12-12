import type { Metadata } from "next";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { notFound } from "next/navigation";
import { listArtistsWithSites } from "@/admin/artists";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireOwner } from "@/admin/request-context";
import { RoleFields } from "@/admin/role-fields";
import { findStaffMember } from "@/admin/staff";
import { Button } from "@/admin/ui/button";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; staff: string }>;
  searchParams: Promise<{ error?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Staff member", await searchParams) };
}

/** Change one Staff member's role on each Artist, or remove them. Workspace owners only. */
export default async function StaffMemberPage({ params, searchParams }: Props) {
  const { workspace: slug, staff: staffId } = await params;
  const problems = problemsFromQuery(await searchParams);
  const { workspace } = await requireOwner(slug);
  const [person, artists] = await Promise.all([
    findStaffMember(getDb(), workspace.id, staffId),
    listArtistsWithSites(getDb(), workspace.id).then((found) => found.items),
  ]);
  if (!person || person.isOwner) notFound();
  const base = adminPath(slug, `/staff/${person.id}`);

  return (
    <>
      <PageHeader title={person.name} back={{ href: adminPath(slug, "/staff"), label: "Staff and roles" }}>
        {person.email}
      </PageHeader>
      <FormChecks idPrefix="staff" problems={problems}>
        <div className="grid max-w-xl gap-6">
          <SectionCard title="Roles">
              <form method="post" action={`${base}/roles`} className="grid gap-4">
                <RoleFields artists={artists} current={person.roles} />
                <Button type="submit" className="justify-self-start">
                  Save roles
                </Button>
              </form>
            </SectionCard>
          <SectionCard title="Remove">
              <p className="text-sm text-muted-foreground">{`${person.name} will be signed out and lose access to this Workspace.`}</p>
              <form method="post" action={`${base}/remove`}>
                <Button type="submit" variant="destructive">{`Remove ${person.name}`}</Button>
              </form>
            </SectionCard>
        </div>
      </FormChecks>
    </>
  );
}
