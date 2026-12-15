import type { Metadata } from "next";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { getDb } from "@/db/client";
import { platformErrorMessage } from "@/platform/platform-error";
import { listPlatformStaff, PLATFORM_ROLE_NAMES, PLATFORM_ROLES, SECOND_STEP_NAMES } from "@/platform/platform-staff";
import { requirePlatformOwnerScreen } from "@/platform/request-context";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Platform staff" };

/** Everyone who can sign in to the Platform admin; add someone. Platform owners only. */
export default async function PlatformStaffPage({ searchParams }: Props) {
  const me = await requirePlatformOwnerScreen();
  const query = await searchParams;
  const people = await listPlatformStaff(getDb());
  const error = platformErrorMessage(query.error);
  const fieldError = (name: string) => (query.field === name ? error : null);

  return (
    <>
      <PageHeader title="Platform staff">People at Band CMS who can sign in here. Workspace Staff never can.</PageHeader>
      {query.added ? <Notice className="mb-6">Added. They&apos;ve been emailed a sign-in link and will set up their second step when they use it.</Notice> : null}
      {query.removed ? <Notice className="mb-6">Removed. They can no longer sign in.</Notice> : null}
      <Table>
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
              <TableCell className="font-medium">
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
              <TableCell>{person.secondStep ? SECOND_STEP_NAMES[person.secondStep] : "Not set up yet"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <SectionCard title="Add Platform staff" className="mt-8 max-w-xl">
        <FormError message={query.field ? null : error} />
        <form method="post" action="/staff/add" className="grid gap-4">
          <Field id="staff-name" name="name" label="Name" required maxLength={200} autoComplete="off" error={fieldError("name")} />
          <Field id="staff-email" name="email" label="Email address" type="email" required autoComplete="off" error={fieldError("email")} />
          <SelectField
            id="staff-role"
            name="role"
            label="Role"
            hint="Platform support see Workspaces, answer help requests and use View as. Platform owners can also change money, suspend Workspaces, see business numbers and manage Platform staff."
            options={PLATFORM_ROLES.map((role) => ({ value: role, label: PLATFORM_ROLE_NAMES[role] }))}
            defaultValue="support"
            error={fieldError("role")}
          />
          <div>
            <Button type="submit">Add and email a sign-in link</Button>
          </div>
        </form>
      </SectionCard>
    </>
  );
}
