import type { Metadata } from "next";
import Link from "next/link";
import { listArtistsWithSites } from "@/admin/artists";
import { ROLE_NAMES } from "@/admin/permissions";
import { adminPath, requireOwner } from "@/admin/request-context";
import { RoleFields } from "@/admin/role-fields";
import { listStaff } from "@/admin/staff";
import { Alert, AlertDescription } from "@/admin/ui/alert";
import { Button } from "@/admin/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/admin/ui/card";
import { Field } from "@/admin/ui/field";
import { PageHeader } from "@/admin/ui/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ error?: string; invited?: string }>;
};

export const metadata: Metadata = { title: "Staff" };

/** Everyone in the Workspace and their roles; invite someone new. Workspace owners only. */
export default async function StaffPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const { error: errorCode, invited } = await searchParams;
  const error = workspaceErrorMessage(errorCode);
  const { workspace } = await requireOwner(slug);
  const [people, artists] = await Promise.all([
    listStaff(getDb(), workspace.id),
    listArtistsWithSites(getDb(), workspace.id),
  ]);

  return (
    <>
      <PageHeader title="Staff and roles" />
      {invited ? (
        <Alert role="status" className="mb-6">
          <AlertDescription>Invitation sent. The link in it works for 7 days.</AlertDescription>
        </Alert>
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
          {people.map((person) => (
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

      <Card className="mt-10 max-w-xl">
        <CardHeader>
          <CardTitle>
            <h2 className="text-lg font-semibold">Invite someone</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form method="post" action={adminPath(slug, "/staff/invite")} className="grid gap-4">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <Field id="invite-email" label="Email address" type="email" name="email" required autoComplete="off" />
            <Field id="invite-name" label="Name" name="name" maxLength={200} autoComplete="off" />
            <RoleFields artists={artists} />
            <Button type="submit" className="justify-self-start">
              Send invitation
            </Button>
          </form>
        </CardContent>
      </Card>
    </>
  );
}
