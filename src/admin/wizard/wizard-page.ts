import type { Metadata } from "next";
import { titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { wizardFor, type WizardStepId } from "@/wizard/site-wizards";
import { stepTitle } from "./wizard-frame";

export type WizardPageProps = {
  params: Promise<{ workspace: string; wizard: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function wizardMetadata(step: WizardStepId, searchParams: WizardPageProps["searchParams"]): Promise<Metadata> {
  return { title: titleWithProblems(stepTitle(step), await searchParams) };
}

/** The signed-in Staff member and the wizard they asked for (a 404 if it is not theirs to see). */
export async function loadWizard(params: WizardPageProps["params"]) {
  const { workspace: slug, wizard: wizardId } = await params;
  const { staff } = await requireStaff(slug);
  const wizard = await wizardFor(getDb(), staff, wizardId).catch(notFoundOnRefusal);
  return { slug, staff, wizard, base: adminPath(slug) };
}
