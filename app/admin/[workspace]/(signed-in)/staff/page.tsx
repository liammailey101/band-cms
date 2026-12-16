import type { Metadata } from "next";
import { titleWithProblems } from "@/admin/forms/problems";
import Link from "next/link";
import { Notice } from "@/admin/components/notice";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { ROLE_NAMES } from "@/admin/permissions";
import { adminPath, requireOwner } from "@/admin/request-context";
import { listStaff } from "@/admin/staff";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Staff", await searchParams) };
}

/** Everyone in the Workspace and their roles. Workspace owners only. */
export default async function StaffPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const { workspace, staff } = await requireOwner(slug);
  const db = getDb();
  const filter = readListFilter(LIST_FILTERS.staff, query);
  const people = await listStaff(db, workspace.id, { filter, page: await pageRequestFor(db, staff.id, "staff", query) });

  return (
    <>
      <PageHeader
        title="Staff and roles"
        actions={
          <Button asChild>
            <Link href={adminPath(slug, "/staff/new")}>Invite someone</Link>
          </Button>
        }
      />
      <FilterBar workspace={slug} path="/staff" id="staff" spec={LIST_FILTERS.staff} filter={filter} total={people.total} noun={["person", "people"]} />
      <>
        {query.invited ? (
          <Notice className="mb-6">Invitation sent. The link in it works for 7 days.</Notice>
        ) : null}
        <Table data-cards="">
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
                <TableCell data-card="title" className="font-medium">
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
        {people.total === 0 && isFiltered(filter) ? <p className="mt-4 text-muted-foreground">No people match these filters.</p> : null}
        <ListPager workspace={slug} path="/staff" query={filter} list="staff" paged={people} noun={["person", "people"]} />

      </>
    </>
  );
}
