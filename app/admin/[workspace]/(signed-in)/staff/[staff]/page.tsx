import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listArtistsWithSites } from "@/admin/artists";
import { adminPath, requireOwner } from "@/admin/request-context";
import { RoleFields } from "@/admin/role-fields";
import { findStaffMember } from "@/admin/staff";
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
      <p>
        <Link href={adminPath(slug, "/staff")}>← Staff</Link>
      </p>
      <h1>{person.name}</h1>
      <p>{person.email}</p>
      {error ? <p role="alert">{error}</p> : null}
      <form method="post" action={`${base}/roles`}>
        <h2>Roles</h2>
        <RoleFields artists={artists} current={person.roles} />
        <button type="submit">Save roles</button>
      </form>
      <form method="post" action={`${base}/remove`}>
        <h2>Remove</h2>
        <p>{`${person.name} will be signed out and lose access to this Workspace.`}</p>
        <button type="submit">{`Remove ${person.name}`}</button>
      </form>
    </>
  );
}
