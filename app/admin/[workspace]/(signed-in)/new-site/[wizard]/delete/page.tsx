import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { Button } from "@/admin/ui/button";
import { loadWizard, type WizardPageProps } from "@/admin/wizard/wizard-page";

export const metadata: Metadata = { title: "Delete this New Site?" };

/** Confirm before a wizard left part-way is deleted, with its answers and photos. */
export default async function DeleteWizardScreen({ params }: Pick<WizardPageProps, "params">) {
  const { wizard, base } = await loadWizard(params);
  const listPath = `${base}/new-site`;
  return (
    <>
      <PageHeader title={`Delete the New Site for ${wizard.artistName}?`} back={{ href: listPath, label: "New Site" }}>
        This deletes its answers and photos for good. It cannot be undone.
      </PageHeader>
      <form method="post" action={`${base}/new-site/${wizard.id}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete
        </Button>
        <Button asChild variant="outline">
          <Link href={listPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
