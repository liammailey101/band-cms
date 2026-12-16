import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireOwner } from "@/admin/request-context";
import { WorkingButton } from "@/admin/components/working-button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { priceOfAnotherSite } from "@/billing/billing";
import { formatPounds } from "@/billing/pricing";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { directionToBuild } from "@/wizard/wizard-build";

type Props = {
  params: Promise<{ workspace: string; wizard: string; direction: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Build the new Site", await searchParams) };
}

/** A slug for the Site's address from the Artist's name: a suggestion the owner can change. */
const suggestedAddress = (name: string) =>
  name
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);

/**
 * Build a Design direction into a new Site (#296), owners only: what it adds
 * to the bill, shown first, then the Site's name and address. Designers ask
 * an owner from the directions instead.
 */
export default async function BuildDirectionPage({ params, searchParams }: Props) {
  const { workspace: slug, wizard, direction } = await params;
  const problems = problemsFromQuery(await searchParams);
  const { staff, workspace } = await requireOwner(slug);
  const db = getDb();
  const shown = await directionToBuild(db, staff, wizard, direction).catch(notFoundOnRefusal);
  const price = await priceOfAnotherSite(db, workspace.id);
  const per = price.after.interval === "year" ? "a year" : "a month";
  const directionsHref = adminPath(slug, `/new-site/${wizard}/directions`);
  const problem = (field: string) => problems.find((p) => p.field === field)?.message;

  return (
    <>
      <PageHeader title={`Build Direction ${shown.number}: ${shown.name}`} back={{ href: directionsHref, label: "Design directions" }} />
      <FormChecks idPrefix="build" problems={problems}>
        <div className="grid max-w-prose gap-6">
          <section aria-labelledby="build-price" className="grid gap-2 rounded-md border p-4">
            <h2 id="build-price" className="font-semibold">
              What it costs
            </h2>
            {price.after.kind === "priced" && price.before.kind === "priced" ? (
              <p>
                {`Building adds a Site on the Standard Plan to your bill, from today: your bill goes from ${formatPounds(price.before.totalPence)} to ${formatPounds(price.after.totalPence)} ${per}, before VAT.`}
              </p>
            ) : (
              <p>Building adds a Site on the Standard Plan to your bill, from today, at the price agreed with Band CMS for your Workspace.</p>
            )}
          </section>
          <form method="post" action={adminPath(slug, `/new-site/${wizard}/directions/${direction}/build/start`)} noValidate className="grid gap-4">
            <p>
              {`${shown.newArtist ? `The Artist ${shown.artistName} is added, with` : `It's a Site for ${shown.artistName}, with`} every Page as a Draft and the photos in the Artist's media library. Nothing is live until you publish it.`}
            </p>
            <Field id="build-name" label="Site name" name="name" defaultValue="Main site" error={problem("name")} summarised />
            <Field
              id="build-subdomain"
              label="Address"
              name="subdomain"
              defaultValue={suggestedAddress(shown.artistName)}
              error={problem("subdomain")}
              summarised
              suffix={`.${platformDomain()}`}
              hint="Letters, numbers and hyphens."
            />
            <div>
              <WorkingButton working="Building the Site and checking it for accessibility. This takes a minute.">Build the Site</WorkingButton>
            </div>
          </form>
        </div>
      </FormChecks>
    </>
  );
}
