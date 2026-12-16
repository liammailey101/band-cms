import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { SelectField } from "@/admin/components/select-field";
import { Button } from "@/admin/ui/button";
import { platformErrorMessage } from "@/platform/platform-error";
import { PLATFORM_ROLE_NAMES, PLATFORM_ROLES } from "@/platform/platform-staff";
import { requirePlatformOwnerScreen } from "@/platform/request-context";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Add Platform staff" };

/** Add someone to the Platform staff; they are emailed a sign-in link. Platform owners only. */
export default async function AddPlatformStaffPage({ searchParams }: Props) {
  await requirePlatformOwnerScreen();
  const query = await searchParams;
  const error = platformErrorMessage(query.error);
  const fieldError = (name: string) => (query.field === name ? error : null);

  return (
    <>
      <PageHeader title="Add Platform staff" back={{ href: "/staff", label: "Platform staff" }}>
        They get an email with a sign-in link, and set up their second step when they use it.
      </PageHeader>
      <FormError message={query.field ? null : error} className="mb-6" />
      <form method="post" action="/staff/add" className="grid max-w-xl gap-4">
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
    </>
  );
}
