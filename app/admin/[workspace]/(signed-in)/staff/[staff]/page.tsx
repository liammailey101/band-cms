import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listArtistsWithSites } from "@/admin/artists";
import { adminPath, requireOwner } from "@/admin/request-context";
import { RoleFields } from "@/admin/role-fields";
import { findStaffMember } from "@/admin/staff";
import { Alert, AlertDescription } from "@/admin/ui/alert";
import { Button } from "@/admin/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/admin/ui/card";
import { PageHeader } from "@/admin/ui/page-header";
import { workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; staff: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Staff member" };

/** Change one Staff member's role on each Artist, or remove them. Workspace owners only. */
export default async function StaffMemberPage({ params, searchParams }: Props) {
  const { workspace: slug, staff: staffId } = await params;
  const error = workspaceErrorMessage((await searchParams).error);
  const { workspace } = await requireOwner(slug);
  const [person, artists] = await Promise.all([
    findStaffMember(getDb(), workspace.id, staffId),
    listArtistsWithSites(getDb(), workspace.id),
  ]);
  if (!person || person.isOwner) notFound();
  const base = adminPath(slug, `/staff/${person.id}`);

  return (
    <>
      <PageHeader title={person.name} back={{ href: adminPath(slug, "/staff"), label: "Staff and roles" }}>
        {person.email}
      </PageHeader>
      {error ? (
        <Alert variant="destructive" className="mb-6">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="grid max-w-xl gap-6">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-lg font-semibold">Roles</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form method="post" action={`${base}/roles`} className="grid gap-4">
              <RoleFields artists={artists} current={person.roles} />
              <Button type="submit" className="justify-self-start">
                Save roles
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-lg font-semibold">Remove</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-sm text-muted-foreground">{`${person.name} will be signed out and lose access to this Workspace.`}</p>
            <form method="post" action={`${base}/remove`}>
              <Button type="submit" variant="destructive">{`Remove ${person.name}`}</Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
