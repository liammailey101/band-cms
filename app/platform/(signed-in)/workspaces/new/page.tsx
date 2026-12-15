import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { Button } from "@/admin/ui/button";
import { platformDomain } from "@/routing/platform-domain";
import { platformErrorMessage } from "@/platform/platform-error";
import { requirePlatformOwnerScreen } from "@/platform/request-context";
import { PAYMENT_GRACE_DAYS } from "@/platform/workspace-invitations";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "New Workspace" };

/** A Platform owner creates a Workspace and invites its first owner (#270). */
export default async function NewWorkspacePage({ searchParams }: Props) {
  await requirePlatformOwnerScreen();
  const query = await searchParams;
  const error = platformErrorMessage(query.error);
  const fieldError = (name: string) => (query.field === name ? error : null);
  return (
    <>
      <PageHeader title="New Workspace" back={{ href: "/workspaces", label: "Workspaces" }}>
        {`Customers join by invitation. The owner is emailed a sign-in link that works for 7 days, and the Workspace has ${PAYMENT_GRACE_DAYS} days to add payment details unless all its Sites are free.`}
      </PageHeader>
      <SectionCard title="Workspace and owner" className="max-w-xl">
        <FormError message={query.field ? null : error} />
        <form method="post" action="/workspaces/new/create" className="grid gap-4">
          <Field id="workspace-name" name="name" label="Workspace name" hint="The management company, such as Midnight Mango." required maxLength={200} error={fieldError("name")} />
          <Field id="workspace-slug" name="slug" label="Admin address" hint={`Letters, numbers and hyphens. Their admin will be at admin.${platformDomain()}/<this>.`} required maxLength={63} autoCapitalize="none" spellCheck={false} error={fieldError("slug")} />
          <Field id="workspace-ownerName" name="ownerName" label="Owner's name" maxLength={200} autoComplete="off" error={fieldError("ownerName")} />
          <Field id="workspace-ownerEmail" name="ownerEmail" label="Owner's email address" type="email" required autoComplete="off" error={fieldError("ownerEmail")} />
          <div>
            <Button type="submit">Create and invite</Button>
          </div>
        </form>
      </SectionCard>
    </>
  );
}
