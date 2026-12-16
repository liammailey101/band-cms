import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { getDb } from "@/db/client";
import { listPlatformStaff, PLATFORM_ROLE_NAMES, SECOND_STEP_NAMES } from "@/platform/platform-staff";
import { requirePlatformOwnerScreen } from "@/platform/request-context";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Platform staff" };

/** Everyone who can sign in to the Platform admin. Platform owners only. */
export default async function PlatformStaffPage({ searchParams }: Props) {
  const me = await requirePlatformOwnerScreen();
  const query = await searchParams;
  const people = await listPlatformStaff(getDb());

  return (
    <>
      <PageHeader
        title="Platform staff"
        actions={
          <Button asChild>
            <Link href="/staff/new">Add Platform staff</Link>
          </Button>
        }
      >People at Band CMS who can sign in here. Workspace Staff never can.</PageHeader>
      {query.added ? <Notice className="mb-6">Added. They&apos;ve been emailed a sign-in link and will set up their second step when they use it.</Notice> : null}
      {query.removed ? <Notice className="mb-6">Removed. They can no longer sign in.</Notice> : null}
      <Table data-cards="">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Name</TableHead>
            <TableHead scope="col">Email</TableHead>
            <TableHead scope="col">Role</TableHead>
            <TableHead scope="col">Second step</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {people.map((person) => (
            <TableRow key={person.id}>
              <TableCell data-card="title" className="font-medium">
                {person.id === me.id ? (
                  `${person.name} (you)`
                ) : (
                  <Link href={`/staff/${person.id}`} className="underline underline-offset-4">
                    {person.name}
                  </Link>
                )}
              </TableCell>
              <TableCell>{person.email}</TableCell>
              <TableCell>{PLATFORM_ROLE_NAMES[person.role]}</TableCell>
              <TableCell data-label="Second step">{person.secondStep ? SECOND_STEP_NAMES[person.secondStep] : "Not set up yet"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
