import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { notFound } from "next/navigation";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { WorkingButton } from "@/admin/components/working-button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { priceOfAnotherSite } from "@/billing/billing";
import { formatPounds } from "@/billing/pricing";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { redesignDraftsInTheWay } from "@/wizard/redesign";
import { directionToBuild } from "@/wizard/wizard-build";

type Props = {
  params: Promise<{ workspace: string; wizard: string; direction: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Build this direction", await searchParams) };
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
  const { staff, workspace } = await requireStaff(slug);
  const db = getDb();
  const shown = await directionToBuild(db, staff, wizard, direction).catch(notFoundOnRefusal);
  if (shown.redesigns) {
    const inTheWay = await redesignDraftsInTheWay(db, staff, wizard, direction).catch(notFoundOnRefusal);
    return <RedesignBuild slug={slug} wizard={wizard} direction={direction} shown={{ ...shown, siteName: shown.redesigns.name }} inTheWay={inTheWay} problems={problems} />;
  }
  if (!staff.isOwner) notFound();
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

/**
 * Build a redesign's direction on its Site (#301): into the Drafts and a new
 * unpublished version of the look, keeping every address and the Content.
 * Unpublished changes it would replace are named first.
 */
function RedesignBuild({
  slug,
  wizard,
  direction,
  shown,
  inTheWay,
  problems,
}: {
  slug: string;
  wizard: string;
  direction: string;
  shown: { number: number; name: string; siteName: string };
  inTheWay: string[];
  problems: ReturnType<typeof problemsFromQuery>;
}) {
  const replaceError = problems.find((p) => p.field === "replaceDrafts")?.message ?? null;
  return (
    <>
      <PageHeader title={`Build Direction ${shown.number}: ${shown.name}`} back={{ href: adminPath(slug, `/new-site/${wizard}/directions`), label: "Design directions" }} />
      <FormChecks idPrefix="build" problems={problems}>
        <form method="post" action={adminPath(slug, `/new-site/${wizard}/directions/${direction}/build/redesign`)} className="grid max-w-prose gap-4">
          <p>{`${shown.siteName}'s Pages get this direction's Page wireframes as Drafts, and its look comes in a new unpublished version. Every Page keeps its address, the Content stays as it is, and the menu keeps its links.`}</p>
          <p>Nothing is live until you publish the Pages and the look. Until then, visitors see the Site as it is, and the old look stays in the versions on the Look screen to go back to.</p>
          {inTheWay.length ? (
            <fieldset className="grid gap-2 rounded-md border border-destructive p-4">
              <legend className="px-1 font-semibold">{`Unpublished changes on ${inTheWay.length} ${inTheWay.length === 1 ? "Page" : "Pages"}`}</legend>
              <p className="text-sm">Building gives these Pages new Drafts, so the unpublished changes on them now will be lost. What visitors see stays as it is.</p>
              <ul className="list-disc pl-6 text-sm">
                {inTheWay.map((title, i) => (
                  <li key={i}>
                    {title}
                    <input type="hidden" name="replacing" value={title} />
                  </li>
                ))}
              </ul>
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  id="build-replaceDrafts"
                  name="replaceDrafts"
                  value="yes"
                  className="mt-1 size-4"
                  aria-invalid={replaceError ? true : undefined}
                  aria-describedby={replaceError ? "build-replaceDrafts-error" : undefined}
                />
                <label htmlFor="build-replaceDrafts">Replace the unpublished changes on these Pages</label>
              </div>
              {replaceError ? (
                <p id="build-replaceDrafts-error" className="text-sm font-medium text-destructive">
                  {replaceError}
                </p>
              ) : null}
            </fieldset>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <WorkingButton working="Building the new design and checking it for accessibility. This takes a minute.">
              Build the new design
            </WorkingButton>
            <Button asChild variant="outline">
              <a href={adminPath(slug, `/new-site/${wizard}/directions`)}>Cancel</a>
            </Button>
          </div>
        </form>
      </FormChecks>
    </>
  );
}
