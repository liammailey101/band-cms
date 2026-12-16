import Link from "next/link";
import { headers } from "next/headers";
import { CreatorAsks, type AskProblems } from "@/admin/components/creator-asks";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { SelectField } from "@/admin/components/select-field";
import { TextAreaField } from "@/admin/components/text-area-field";
import { WorkingButton } from "@/admin/components/working-button";
import { problemsFromQuery } from "@/admin/forms/problems";
import { siteAddress } from "@/admin/paths";
import { adminOrigin } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { PREVIEW_LABEL } from "@/routing/route-request";
import { SITE_WIREFRAMES } from "@/wireframes/wireframes";
import { DIRECTION_MIXES_MAX, WIZARD_MIX_MAX_LENGTH, wizardDirectionsFor, type WizardDirectionView } from "@/wizard/wizard-directions";
import { wizardPreviewAddress, wizardPreviewToken } from "@/wizard/wizard-preview";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("directions", searchParams);

const ORIGIN_BADGES: Partial<Record<WizardDirectionView["origin"], string>> = { match: "Your own site", mix: "Mix", swap: "Site wireframe swapped" };

/**
 * Design directions (#295): the AI site creator's three directions for the
 * checked answers (or one faithful version of the Artist's own site), each
 * previewed at desktop and phone widths on the preview host, with every
 * Page openable. The Designer may ask for a second set, mix directions, or
 * swap one's Site wireframe; mixes and swaps share one allowance.
 */
export default async function WizardDirectionsStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base, staff } = await loadWizard(params);
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const asked = Number(query.asked) || 0;
  const shown = await wizardDirectionsFor(getDb(), staff, wizard.id);
  const stepPath = `${base}/new-site/${wizard.id}`;
  const previewOrigin = siteAddress(adminOrigin(await headers()), PREVIEW_LABEL, platformDomain());
  const now = new Date();
  const waiting = shown.asks.some((a) => a.open);
  const canAsk = shown.checked && shown.roundsLeft > 0 && !waiting;
  const askProblems: AskProblems = query.ask ? { askId: query.ask, problems } : null;
  const askLabel = shown.matchOwnSite ? "Show me a version of our own site" : shown.directions.length ? "Show me three more directions" : "Show me three directions";
  const intro = shown.matchOwnSite
    ? "The AI site creator makes one version of the new Site that looks like your own site. Open any of its Pages to check it."
    : "The AI site creator gives three different directions for your answers. Open any of their Pages, then mix them or swap a Site wireframe if none is quite right.";

  return (
    <WizardFrame base={base} wizard={wizard} step="directions" intro={intro}>
      <FormChecks idPrefix="wizard" problems={query.ask ? [] : problems}>
        <div className="grid gap-8">
          {!shown.checked ? (
            <Notice>
              {shown.directions.length
                ? "You've changed your answers since these directions were made. "
                : "Your answers need confirming before the AI site creator starts. "}
              <Link href={`${stepPath}/check`} className="underline underline-offset-4">
                Check your answers
              </Link>
              {shown.directions.length && shown.roundsLeft > 0 ? " to get directions for them." : "."}
            </Notice>
          ) : null}
          {asked > 0 ? (
            <Notice>{`Asked: ${asked === 1 ? "your Workspace owner was" : `your ${asked} Workspace owners were`} emailed a link to these directions.`}</Notice>
          ) : null}
          {shown.asks.length > 0 && (waiting || shown.directions.length === 0) ? (
            <section id="asks" tabIndex={-1} aria-labelledby="asks-heading" className="grid gap-3">
              <h2 id="asks-heading" className="text-lg font-semibold">
                {waiting ? "Before it designs, the creator asks" : "What the creator asked"}
              </h2>
              {query.answered === "all" ? <Notice>Thanks. The creator will use your answers: show the directions when you&apos;re ready.</Notice> : null}
              <CreatorAsks asks={shown.asks} action={(askId) => `${stepPath}/asks/${askId}`} refused={askProblems} headingLevel={3} />
            </section>
          ) : null}
          {shown.directions.length === 0 && canAsk ? (
            <form method="post" action={`${stepPath}/directions/ask`} className="grid justify-items-start gap-3">
              <p>It takes a minute or two. Nothing is saved to a Site until you build one.</p>
              <WorkingButton working="The AI site creator is designing. This takes a minute or two.">{askLabel}</WorkingButton>
            </form>
          ) : null}
          {shown.directions.length ? (
            <ol reversed className="grid gap-6" aria-label="Design directions, newest first">
              {[...shown.directions].reverse().map((direction) => (
                <DirectionCard
                  key={direction.id}
                  direction={direction}
                  stepPath={stepPath}
                  preview={(path) => wizardPreviewAddress(previewOrigin, wizardPreviewToken(direction.id, now), path)}
                  canSwap={shown.mixesLeft > 0}
                  mayBuild={staff.isOwner || wizard.siteId !== null}
                  swapError={problems.find((p) => p.field === `swap-${direction.id}`)?.message ?? null}
                />
              ))}
            </ol>
          ) : null}
          {shown.directions.length && canAsk && !shown.matchOwnSite ? (
            <form method="post" action={`${stepPath}/directions/ask`} className="grid justify-items-start gap-3 rounded-md border p-4">
              <p>None quite right? The AI site creator can try three more, unlike these. This is your last set for this New Site.</p>
              <WorkingButton variant="secondary" working="The AI site creator is designing. This takes a minute or two.">
                {askLabel}
              </WorkingButton>
            </form>
          ) : null}
          {shown.directions.length && shown.mixesLeft > 0 ? (
            <form method="post" action={`${stepPath}/directions/mix`} noValidate className="grid gap-3">
              <TextAreaField
                id="wizard-instruction"
                name="instruction"
                label="Ask for a mix"
                hint={`Say what to take from which direction, such as "the fonts of 2 with the colours of 1". ${shown.mixesLeft} of ${DIRECTION_MIXES_MAX} mixes and Site wireframe swaps left.`}
                maxLength={WIZARD_MIX_MAX_LENGTH}
                rows={2}
                error={problems.find((p) => p.field === "instruction")?.message ?? null}
              />
              <div>
                <WorkingButton variant="secondary" working="The AI site creator is mixing. This takes a minute or two.">
                  Mix
                </WorkingButton>
              </div>
            </form>
          ) : shown.directions.length ? (
            <p className="text-sm text-muted-foreground">{`This New Site has had all ${DIRECTION_MIXES_MAX} of its mixes and Site wireframe swaps.`}</p>
          ) : null}
        </div>
      </FormChecks>
    </WizardFrame>
  );
}

function DirectionCard({
  direction,
  stepPath,
  preview,
  canSwap,
  mayBuild,
  swapError,
}: {
  direction: WizardDirectionView;
  stepPath: string;
  preview: (path: string) => string;
  canSwap: boolean;
  /** Building a new Site adds to the bill, so only owners build one; a redesign (#301) changes a Site the Designer may already design. */
  mayBuild: boolean;
  swapError: string | null;
}) {
  const name = `Direction ${direction.number}`;
  const badge = ORIGIN_BADGES[direction.origin];
  const swapId = `wizard-swap-${direction.id}`;
  return (
    <li className="grid gap-4 rounded-md border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{`${name}: ${direction.name}`}</h2>
        {badge ? <Badge variant="muted">{badge}</Badge> : null}
      </div>
      {direction.asked ? <p className="text-sm text-muted-foreground">{`Asked for: ${direction.asked}`}</p> : null}
      <p>{direction.why}</p>
      {/* A new Site adds to the bill, so only owners build one and a Designer asks them (#296); a redesign is built by whoever may design the Site (#301). */}
      {mayBuild ? (
        <p>
          <Button asChild>
            <Link href={`${stepPath}/directions/${direction.id}/build`}>
              Build this direction
              <span className="sr-only">{` (${name})`}</span>
            </Link>
          </Button>
        </p>
      ) : (
        <form method="post" action={`${stepPath}/directions/${direction.id}/ask-owners`} className="flex flex-wrap items-center gap-3">
          <Button type="submit">
            Ask an owner to build this
            <span className="sr-only">{` (${name})`}</span>
          </Button>
          <span className="text-sm text-muted-foreground">Building adds a Site to the bill, so a Workspace owner builds it.</span>
        </form>
      )}
      {/* Small pictures of the home page at desktop and phone widths; the links below open them to use. */}
      <div className="flex flex-wrap items-start gap-4" aria-hidden="true">
        <div className="h-[240px] w-[320px] overflow-hidden rounded border bg-muted">
          <iframe src={preview("/")} title={`${name} home page on a desktop`} tabIndex={-1} loading="lazy" inert className="pointer-events-none h-[960px] w-[1280px] origin-top-left scale-[0.25] border-0" />
        </div>
        <div className="h-[240px] w-[117px] overflow-hidden rounded border bg-muted">
          <iframe src={preview("/")} title={`${name} home page on a phone`} tabIndex={-1} loading="lazy" inert className="pointer-events-none h-[800px] w-[390px] origin-top-left scale-[0.3] border-0" />
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="font-medium">{`Open a Page of ${name}`}</h3>
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {direction.pages.map((page) => (
            <li key={page.kind}>
              <a href={preview(page.path)} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                {page.title}
                <span className="sr-only">{` (${name}, opens in a new tab)`}</span>
              </a>
              <span className="text-sm text-muted-foreground">{` (${page.wireframeName})`}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">{`Site wireframe (the header, menu and footer around every Page): ${direction.siteWireframeName}.`}</p>
      </div>
      {canSwap ? (
        <form method="post" action={`${stepPath}/directions/${direction.id}/swap`} className="flex flex-wrap items-end gap-3">
          <SelectField
            id={swapId}
            name="siteWireframe"
            label={`Swap ${name}'s Site wireframe`}
            hint="The header, menu and footer around every Page. Keeps its look and Page wireframes. Counts as a mix."
            options={SITE_WIREFRAMES.filter((w) => w.id !== direction.siteWireframe).map((w) => ({ value: w.id, label: `${w.name}: ${w.description}` }))}
            error={swapError}
            summarised
          />
          <Button type="submit" variant="outline">
            Swap
            <span className="sr-only">{` ${name}'s Site wireframe`}</span>
          </Button>
        </form>
      ) : null}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{`The CSS it wrote for ${name}`}</summary>
        <pre tabIndex={0} role="region" aria-label={`${name} CSS`} className="mt-2 max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
          {direction.css}
        </pre>
      </details>
    </li>
  );
}
