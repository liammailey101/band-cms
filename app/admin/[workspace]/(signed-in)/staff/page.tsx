import type { Metadata } from "next";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import Link from "next/link";
import { listArtistsWithSites } from "@/admin/artists";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { ROLE_NAMES } from "@/admin/permissions";
import { adminPath, requireOwner } from "@/admin/request-context";
import { RoleFields } from "@/admin/role-fields";
import { listStaff } from "@/admin/staff";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; invited?: string; page?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Staff", await searchParams) };
}

/** Everyone in the Workspace and their roles; invite someone new. Workspace owners only. */
export default async function StaffPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const { workspace, staff } = await requireOwner(slug);
  const db = getDb();
  const [people, artists] = await Promise.all([
    listStaff(db, workspace.id, await pageRequestFor(db, staff.id, "staff", query)),
    listArtistsWithSites(db, workspace.id).then((found) => found.items),
  ]);

  return (
    <>
      <PageHeader title="Staff and roles" />
      <FormChecks idPrefix="invite" problems={problems}>
        {query.invited ? (
          <Notice className="mb-6">Invitation sent. The link in it works for 7 days.</Notice>
        ) : null}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col">Email</TableHead>
              <TableHead scope="col">Roles</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.items.map((person) => (
              <TableRow key={person.id}>
                <TableCell className="font-medium">
                  {person.isOwner ? (
                    person.name
                  ) : (
                    <Link href={adminPath(slug, `/staff/${person.id}`)} className="underline underline-offset-4">
                      {person.name}
                    </Link>
                  )}
                </TableCell>
                <TableCell>{person.email}</TableCell>
                <TableCell className="whitespace-normal">
                  {person.isOwner
                    ? ROLE_NAMES.owner
                    : person.roles.length > 0
                      ? person.roles.map((r) => `${ROLE_NAMES[r.role]} of ${r.artistName}`).join(", ")
                      : "No Artists yet"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPager workspace={slug} path="/staff" list="staff" paged={people} noun={["person", "people"]} />

        <SectionCard title="Invite someone" className="mt-10 max-w-xl">
            <form method="post" action={adminPath(slug, "/staff/invite")} noValidate className="grid gap-4">
              <Field id="invite-email" label="Email address" type="email" name="email" autoComplete="off" check="email" error={problems.find((p) => p.field === "email")?.message} summarised />
              <Field id="invite-name" label="Name" name="name" autoComplete="off" check="optionalName" count="name" error={problems.find((p) => p.field === "name")?.message} summarised />
              <RoleFields artists={artists} />
              <Button type="submit" className="justify-self-start">
                Send invitation
              </Button>
            </form>
          </SectionCard>
      </FormChecks>
    </>
  );
}
