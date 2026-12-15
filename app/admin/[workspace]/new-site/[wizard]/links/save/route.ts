import { field, handleStaffForm } from "@/admin/request-context";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";
import { configuredSiteCapture } from "@/ai/site-capture";
import { getDb } from "@/db/client";
import { addWizardLink } from "@/wizard/inspiration";

/** Screenshotting a site opens a browser and can take its full time. */
export const maxDuration = 120;

/** Add one site the Designer likes, screenshot it, and come back to add another. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/links`, async (signedIn, form) => {
    const waiting = await addWizardLink(
      getDb(),
      signedIn.staff,
      wizard,
      {
        url: field(form, "url"),
        note: field(form, "note"),
        tags: form.getAll("tags").filter((value): value is string => typeof value === "string"),
        ownSite: form.get("ownSite") === "yes",
        ownSiteConfirmed: form.get("ownSiteConfirmed") === "yes",
        screenshots: form.getAll("screenshots").filter((value): value is File => typeof value !== "string"),
      },
      configuredSiteCapture(),
    );
    return `/new-site/${wizard}/links?${waiting ? "waiting=1" : "added=1"}`;
  });
}
