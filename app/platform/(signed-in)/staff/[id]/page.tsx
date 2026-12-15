import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { Button } from "@/admin/ui/button";
import { getDb } from "@/db/client";
import { platformErrorMessage } from "@/platform/platform-error";
import { findPlatformStaffMember, PLATFORM_ROLE_NAMES, PLATFORM_ROLES, SECOND_STEP_NAMES } from "@/platform/platform-staff";
import { requirePlatformOwnerScreen } from "@/platform/request-context";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Platform staff member" };

/** One Platform staff member: change their role, reset their second step or remove them. Platform owners only, never on themselves. */
export default async function PlatformStaffMemberPage({ params, searchParams }: Props) {
  const me = await requirePlatformOwnerScreen();
  const { id } = await params;
  const query = await searchParams;
  const person = await findPlatformStaffMember(getDb(), id);
  if (!person || person.id === me.id) notFound();
  const error = platformErrorMessage(query.error);

  return (
    <>
      <PageHeader title={person.name} back={{ href: "/staff", label: "Platform staff" }}>
        {`${person.email} · ${PLATFORM_ROLE_NAMES[person.role]} · Second step: ${person.secondStep ? SECOND_STEP_NAMES[person.secondStep] : "not set up yet"}`}
      </PageHeader>
      {query.saved ? <Notice className="mb-6">Role saved.</Notice> : null}
      {query.reset ? <Notice className="mb-6">Second step reset. They&apos;ll set up a new one next time they sign in.</Notice> : null}
      <FormError message={query.field ? null : error} className="mb-6" />
      <div className="grid max-w-xl gap-6">
        <SectionCard title="Role">
          <form method="post" action={`/staff/${person.id}/role`} className="grid gap-4">
            <SelectField
              id="member-role"
              name="role"
              label="Role"
              options={PLATFORM_ROLES.map((role) => ({ value: role, label: PLATFORM_ROLE_NAMES[role] }))}
              defaultValue={person.role}
              error={query.field === "role" ? error : null}
            />
            <div>
              <Button type="submit">Save role</Button>
            </div>
          </form>
        </SectionCard>

        <SectionCard title="Second step">
          <p>If they lose their phone or passkey, reset it: they are signed out and set up a new one with their next emailed link.</p>
          {query.confirm === "reset" ? (
            <form method="post" action={`/staff/${person.id}/reset`} className="flex flex-wrap items-center gap-3">
              <p id="confirm-reset" className="w-full font-medium">{`Reset ${person.name}'s second step?`}</p>
              <Button type="submit" variant="destructive" autoFocus aria-describedby="confirm-reset">
                Yes, reset it
              </Button>
              <Link href={`/staff/${person.id}`} className="underline underline-offset-4">
                Cancel
              </Link>
            </form>
          ) : (
            <div>
              <Button asChild variant="destructive-outline">
                <Link href={`/staff/${person.id}?confirm=reset`}>Reset second step</Link>
              </Button>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Remove">
          <p>They will no longer be able to sign in to the Platform admin.</p>
          {query.confirm === "remove" ? (
            <form method="post" action={`/staff/${person.id}/remove`} className="flex flex-wrap items-center gap-3">
              <p id="confirm-remove" className="w-full font-medium">{`Remove ${person.name} from Platform staff?`}</p>
              <Button type="submit" variant="destructive" autoFocus aria-describedby="confirm-remove">
                Yes, remove them
              </Button>
              <Link href={`/staff/${person.id}`} className="underline underline-offset-4">
                Cancel
              </Link>
            </form>
          ) : (
            <div>
              <Button asChild variant="destructive-outline">
                <Link href={`/staff/${person.id}?confirm=remove`}>Remove from Platform staff</Link>
              </Button>
            </div>
          )}
        </SectionCard>
      </div>
    </>
  );
}
