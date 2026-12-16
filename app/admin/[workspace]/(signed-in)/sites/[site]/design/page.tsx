import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { TextAreaField } from "@/admin/components/text-area-field";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal, WORKSPACE_ERROR_MESSAGES } from "@/admin/workspace-error";
import { BRIEF_IMAGES_MAX, BRIEF_NOTE_MAX_LENGTH, briefImageSummaries, type BriefImageSummary } from "@/ai/design-brief-images";
import { DESIGN_PREVIEW_PREFIX, designPreviewToken } from "@/ai/design-preview";
import { REFERENCE_SHOTS_MAX, REFERENCE_SITES_MAX, referenceSiteSummaries, type ReferenceSiteSummary } from "@/ai/reference-sites";
import {
  configuredDesignModel,
  DESIGN_BRIEF_MAX_LENGTH,
  designSessionsFor,
  DIRECTIONS_OFFERED,
  draftsReplacedByBuilding,
  MIX_REQUEST_MAX_LENGTH,
  type DesignDirectionSummary,
  type DesignSessionSummary,
} from "@/ai/design-sessions";
import { CREATOR_DAYS, CREATOR_STEP_CAP, CREATOR_STEPS_PER_HOUR, creatorFor, FREE_STEPS, STEP_PACK_MONTHS, STEP_PACK_STEPS, stepAllowance, type CreatorStatus, type StepAllowance } from "@/ai/creator-purchase";
import { AI_CREATOR_PENCE, formatPounds, PRO_STEPS_PER_MONTH, STEP_PACK_PENCE } from "@/billing/pricing";
import { stripeGateway } from "@/billing/gateway";
import { formatSiteDate, formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<
    Partial<Record<"error" | "field" | "detail" | "session" | "mixed" | "mix-failed" | "built" | "made" | "changed" | "skipped" | "theme" | "confirm" | "paid" | "free" | "pack" | "asked", string>>
  >;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Design with AI", await searchParams) };
}

const FAILURES = {
  refused: "The AI declined this brief, so no directions came back. Try describing the Site differently.",
  failed: "No usable directions came back this time. Try again; if it keeps happening, tell us.",
} as const;

/**
 * The AI site creator: a Designer writes a Design brief and gets three
 * Design directions (a Base template with the Site's whole look as CSS),
 * previewed side by side. They may ask for a mix, then build the Site from
 * one: its Pages as Drafts and an unpublished Theme version. Nothing goes
 * live until they publish. Designers of the Site's Artist and owners only.
 */
export default async function DesignScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const { site, sessions } = await designSessionsFor(getDb(), staff, siteId).catch(notFoundOnRefusal);
  const briefImages = await briefImageSummaries(getDb(), sessions.map((s) => s.id));
  const referenceSites = await referenceSiteSummaries(getDb(), sessions.map((s) => s.id));
  const ready = configuredDesignModel() !== null;
  const problems = problemsFromQuery(query);
  const fieldError = (field: string) => problems.find((p) => p.field === field)?.message ?? null;
  const otherError = problems.find((p) => !p.field)?.message ?? null;
  const base = adminPath(slug, `/sites/${siteId}/design`);
  const siteOrigin = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());
  const now = new Date();
  const previewOf = (direction: DesignDirectionSummary) => `${siteOrigin}${DESIGN_PREVIEW_PREFIX}/${designPreviewToken(direction.id, now)}`;
  const confirming = query.session && query.confirm ? { sessionId: query.session, directionId: query.confirm } : null;
  const replaced = confirming ? await draftsReplacedByBuilding(getDb(), staff, siteId, confirming.sessionId, confirming.directionId).catch(notFoundOnRefusal) : [];
  const [creator, allowance] = await Promise.all([creatorFor(getDb(), siteId, now), stepAllowance(getDb(), siteId, now)]);
  const payAs: BuildAs = staff.isOwner ? (stripeGateway() ? "pay" : "none") : "ask";
  const buildAs: BuildAs = creator.window ? "build" : creator.waitingForPayment ? "none" : staff.isOwner && creator.freeCreatorsLeft > 0 ? "free" : payAs;
  const notice = query.built
    ? builtNotice(query)
    : query.paid
      ? "Thank you. Once Stripe confirms the payment, which takes a few seconds, build the Site from the direction you chose."
      : query.free
        ? "Done: one of your Workspace's free builds is used on this Site. Build it from the direction you chose."
      : query.pack
        ? `Thank you. The ${STEP_PACK_STEPS} steps are added once Stripe confirms the payment, which takes a few seconds.`
      : query.asked
        ? `Asked: ${query.asked === "1" ? "your Workspace owner was" : `your ${query.asked} Workspace owners were`} emailed a link to this screen.`
        : query.mixed
      ? `Mixed: direction ${query.mixed} is below.`
      : query["mix-failed"]
        ? "No usable mix came back this time. Try asking differently."
        : null;

  return (
    <>
      <PageHeader
        title={`${site.name}: Design with AI`}
      >
        Describe the Site you want and the AI site creator offers three Design directions. Building from one changes only Drafts.
      </PageHeader>

      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      {otherError ? (
        <p role="alert" className="mb-6 font-medium text-destructive">
          {otherError}
        </p>
      ) : null}

      {/* Paying comes first only until the sprint is open; then the brief does (#261). */}
      {creator.window ? null : <CreatorPanel creator={creator} allowance={allowance} buildAs={buildAs} buyPacksAs={payAs} base={base} />}

      {!ready ? (
        <Notice className="mb-6">Design with AI is not set up yet on this copy of Band CMS, so briefs can&apos;t be sent. Everything else works as usual.</Notice>
      ) : !creator.window ? (
        <Notice className="mb-10">{WORKSPACE_ERROR_MESSAGES[creator.bought ? "creator-ended" : "creator-not-bought"]}</Notice>
      ) : (
        <FormChecks idPrefix="design" problems={problems.filter((p) => p.field === "brief" || p.field === "images" || p.field === "references")}>
          <form id="brief" method="post" action={`${base}/start`} encType="multipart/form-data" noValidate className="mb-10 grid max-w-3xl gap-4">
            <TextAreaField
              id="design-brief"
              name="brief"
              label="Design brief"
              hint="The band, the feel you're after, colours and fonts. Plain words are fine."
              maxLength={DESIGN_BRIEF_MAX_LENGTH}
              rows={8}
              error={fieldError("brief")}
            />
            <BriefImagesFields error={fieldError("images")} />
            <ReferenceSitesFields error={fieldError("references")} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button type="submit">Offer three directions</Button>
              <p className="text-sm">{`Included in this Site's design sprint, until ${formatSiteDate(creator.window.endsAt)}: briefs use none of its steps.`}</p>
            </div>
            <p className="text-sm text-muted-foreground">This can take a few minutes. Keep this page open.</p>
            <details className="max-w-prose text-sm">
              <summary className="cursor-pointer font-medium">Full pricing terms</summary>
              <p className="mt-2 text-muted-foreground">
                {`The design sprint costs ${CREATOR_PRICE} plus VAT, once per Site, for ${CREATOR_DAYS} days of briefs here and refining: up to ${CREATOR_STEP_CAP} steps, ${CREATOR_STEPS_PER_HOUR} an hour. A New Site's first design is free, with ${FREE_STEPS} AI steps to refine it. Pro Sites get ${PRO_STEPS_PER_MONTH} steps a month, and step packs add ${STEP_PACK_STEPS} steps for ${formatPounds(STEP_PACK_PENCE)} each, usable for ${STEP_PACK_MONTHS} months.`}
              </p>
            </details>
          </form>
        </FormChecks>
      )}

      {creator.window ? <CreatorPanel creator={creator} allowance={allowance} buildAs={buildAs} buyPacksAs={payAs} base={base} /> : null}

      <section aria-labelledby="designs-heading" className="grid gap-6">
        <h2 id="designs-heading" className="text-lg font-semibold">
          Briefs
        </h2>
        {sessions.length === 0 ? <p className="text-sm text-muted-foreground">No briefs yet.</p> : null}
        {sessions.map((session) => (
          <SessionCard
            key={session.id}
            session={session}
            isNew={query.session === session.id}
            images={briefImages.filter((image) => image.sessionId === session.id)}
            references={referenceSites.filter((reference) => reference.sessionId === session.id)}
            referenceProblems={query.session === session.id ? problems.filter((p) => p.field.startsWith("reference")) : []}
            base={base}
            previewOf={previewOf}
            ready={ready}
            mixProblems={query.session === session.id ? problems.filter((p) => p.field === "instruction") : []}
            confirm={confirming?.sessionId === session.id && replaced.length > 0 ? { directionId: confirming.directionId, pages: replaced } : null}
            buildAs={buildAs}
          />
        ))}
      </section>
    </>
  );
}

function SessionCard({
  session,
  isNew,
  images,
  references,
  referenceProblems,
  base,
  previewOf,
  ready,
  mixProblems,
  confirm,
  buildAs,
}: {
  session: DesignSessionSummary;
  isNew: boolean;
  images: BriefImageSummary[];
  references: ReferenceSiteSummary[];
  referenceProblems: ReturnType<typeof problemsFromQuery>;
  base: string;
  previewOf: (direction: DesignDirectionSummary) => string;
  ready: boolean;
  mixProblems: ReturnType<typeof problemsFromQuery>;
  confirm: { directionId: string; pages: string[] } | null;
  buildAs: BuildAs;
}) {
  const offered = session.directions.filter((d) => d.mixRequest === null).length;
  const waiting = references.filter((reference) => reference.status === "waiting");
  const confirming = confirm ? session.directions.find((d) => d.id === confirm.directionId) : undefined;
  const heading = `design-${session.id}-heading`;
  if (session.refinesSite) {
    return (
      <article id={`design-${session.id}`} aria-labelledby={heading} className="grid gap-4 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={heading} className="font-semibold">{`Refining the Site as it is, from ${formatSiteDateTime(session.createdAt)}`}</h3>
          {session.createdBy ? <span className="text-sm text-muted-foreground">{session.createdBy}</span> : null}
        </div>
        <p>
          <Button asChild>
            <Link href={`${base}/${session.id}`}>Refine with AI</Link>
          </Button>
        </p>
      </article>
    );
  }
  return (
    <article id={`design-${session.id}`} aria-labelledby={heading} className="grid gap-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={heading} className="font-semibold">{`Brief of ${formatSiteDateTime(session.createdAt)}`}</h3>
        {isNew ? <Badge>Latest</Badge> : null}
        {session.createdBy ? <span className="text-sm text-muted-foreground">{session.createdBy}</span> : null}
      </div>
      <p className="whitespace-pre-line text-sm">{session.brief}</p>
      {images.length > 0 ? (
        <ul className="grid gap-1 text-sm" aria-label="Brief images">
          {images.map((image) => (
            <li key={image.number}>
              {`Image ${image.number}, ${image.filename}${image.note ? `: ${image.note}` : ""}. `}
              <span className="text-muted-foreground">{image.mediaId ? "In the media library; the AI may place it." : "Inspiration only."}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {references.length > 0 ? (
        <ul className="grid gap-1 text-sm" aria-label="Reference sites">
          {references.map((reference) => (
            <li key={reference.number}>
              {`Reference site ${reference.number}, ${reference.url}${reference.note ? `: ${reference.note}` : ""}. `}
              <span className="text-muted-foreground">{REFERENCE_STATUS[reference.status]}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {session.directions.length === 0 && !session.failure && waiting.length > 0 ? (
        waiting.map((reference) => (
          <WaitingReference key={reference.number} sessionId={session.id} reference={reference} base={base} problems={referenceProblems} />
        ))
      ) : session.directions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{session.failure ? FAILURES[session.failure] : "Still working, or stopped before it finished."}</p>
      ) : (
        <>
          {offered < DIRECTIONS_OFFERED ? (
            <p className="text-sm text-muted-foreground">{`Only ${offered} of ${DIRECTIONS_OFFERED} directions came back usable for this brief. Pick from these, ask for a mix, or send the brief again.`}</p>
          ) : null}
          {confirm && confirming ? (
            <div id="confirm-build" role="alert" className="grid gap-3 rounded-md border border-destructive p-4">
              <h4 className="font-semibold">{`Replace unpublished changes on ${confirm.pages.length} ${confirm.pages.length === 1 ? "Page" : "Pages"}?`}</h4>
              <p className="text-sm">{`Building Direction ${confirming.number} gives these Pages new Drafts, so the unpublished changes on them now will be lost. What visitors see stays as it is.`}</p>
              <ul className="list-disc pl-6 text-sm">
                {confirm.pages.map((title, i) => (
                  <li key={i}>{title}</li>
                ))}
              </ul>
              <form method="post" action={`${base}/${session.id}/${confirming.id}/build`} className="flex flex-wrap gap-2">
                <input type="hidden" name="replaceDrafts" value="yes" />
                <Button type="submit" variant="destructive">
                  {`Replace and build Direction ${confirming.number}`}
                </Button>
                <Button asChild variant="outline">
                  <Link href={`${base}?session=${session.id}#design-${session.id}`}>Cancel</Link>
                </Button>
              </form>
            </div>
          ) : null}
          <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,24rem),1fr))]">
            {session.directions.map((direction) => (
              <DirectionCard
                key={direction.id}
                sessionId={session.id}
                direction={direction}
                preview={previewOf(direction)}
                base={base}
                built={session.builtDirectionId === direction.id}
                buildAs={buildAs}
              />
            ))}
          </ul>
          {session.builtDirectionId ? (
            <p>
              <Button asChild>
                <Link href={`${base}/${session.id}`}>Refine with AI</Link>
              </Button>
            </p>
          ) : null}
          {ready && session.mixesLeft > 0 ? (
            <FormChecks idPrefix={`mix-${session.id}`} problems={mixProblems}>
              <form id={`mix-${session.id}`} method="post" action={`${base}/${session.id}/mix`} noValidate className="grid max-w-3xl gap-3">
                <TextAreaField
                  id={`mix-${session.id}-instruction`}
                  name="instruction"
                  label="Ask for a mix"
                  hint={`Say what to take from which direction, such as "the fonts of 2 with the colours of 1". ${session.mixesLeft} more ${session.mixesLeft === 1 ? "mix" : "mixes"} for this brief.`}
                  maxLength={MIX_REQUEST_MAX_LENGTH}
                  rows={2}
                  error={mixProblems[0]?.message ?? null}
                />
                <Button type="submit" variant="secondary" className="justify-self-start">
                  Mix
                </Button>
              </form>
            </FormChecks>
          ) : null}
        </>
      )}
    </article>
  );
}

function DirectionCard({ sessionId, direction, preview, base, built, buildAs }: { sessionId: string; direction: DesignDirectionSummary; preview: string; base: string; built: boolean; buildAs: BuildAs }) {
  const name = `Direction ${direction.number}`;
  return (
    <li className="grid content-start gap-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">{`${name}: ${direction.templateName ?? direction.templateId}`}</h4>
        {direction.mixRequest ? <Badge variant="muted">Mix</Badge> : null}
        {built ? <Badge>Built</Badge> : null}
      </div>
      {/* A small picture of the home page; the link below opens it to use. */}
      <div className="h-[288px] w-full max-w-[384px] overflow-hidden rounded border bg-muted" aria-hidden="true">
        <iframe
          src={preview}
          title={`${name} home page preview`}
          tabIndex={-1}
          loading="lazy"
          inert
          className="pointer-events-none h-[960px] w-[1280px] origin-top-left scale-[0.3] border-0"
        />
      </div>
      {direction.mixRequest ? <p className="text-sm text-muted-foreground">{`Asked for: ${direction.mixRequest}`}</p> : null}
      <p className="text-sm">{direction.summary}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href={preview} target="_blank" rel="noreferrer">
            Preview
            <span className="sr-only">{` ${name} (opens in a new tab)`}</span>
          </Link>
        </Button>
        {buildAs === "build" ? (
          <form method="post" action={`${base}/${sessionId}/${direction.id}/build`}>
            <Button type="submit">
              Build the Site from this
              <span className="sr-only">{` (${name})`}</span>
            </Button>
          </form>
        ) : buildAs === "pay" || buildAs === "free" ? (
          <form method="post" action={`${base}/buy`}>
            <input type="hidden" name="session" value={sessionId} />
            <Button type="submit">
              {buildAs === "free" ? "Use a free build" : `Pay ${CREATOR_PRICE} to build`}
              <span className="sr-only">{` (${name})`}</span>
            </Button>
          </form>
        ) : buildAs === "ask" ? (
          <form method="post" action={`${base}/ask`}>
            <input type="hidden" name="session" value={sessionId} />
            <Button type="submit">
              Ask your owner to pay
              <span className="sr-only">{` to build ${name}`}</span>
            </Button>
          </form>
        ) : null}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">The CSS it wrote</summary>
        <pre tabIndex={0} aria-label={`${name} CSS`} className="mt-2 max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
          {direction.css}
        </pre>
      </details>
    </li>
  );
}

/** What a direction's build button does: build, send an owner to pay or use a free build (#219), have a Designer ask the owners, or nothing (payments are off). */
type BuildAs = "build" | "pay" | "free" | "ask" | "none";

/** Whole-pound prices as screens say them: "£149". */
const price = (pence: number) => formatPounds(pence).replace(/\.00$/, "");
const CREATOR_PRICE = price(AI_CREATOR_PENCE);
const STEP_PACK_PRICE = price(STEP_PACK_PENCE);

/**
 * Paying for Design with AI on this Site (#215, #297): the free steps left
 * after a New Site build, the design sprint's price and what it includes, and the way to pay (owners) or ask (Designers);
 * once paid, the days left and steps used. Then the Pro Plan's steps (#216)
 * and step packs (#217), which can refine the Site as it is.
 */
function CreatorPanel({ creator, allowance, buildAs, buyPacksAs, base }: { creator: CreatorStatus; allowance: StepAllowance; buildAs: BuildAs; buyPacksAs: BuildAs; base: string }) {
  return (
    <section id="creator" aria-labelledby="creator-heading" className="mb-8 grid max-w-3xl gap-3 rounded-lg border bg-card p-4">
      <h2 id="creator-heading" className="font-semibold">
        Paying for Design with AI
      </h2>
      {allowance.free ? (
        <p className="text-sm">{`Free with the New Site build: ${allowance.free.left} of ${allowance.free.cap} AI steps left.`}</p>
      ) : null}
      {allowance.pro ? (
        <div className="grid gap-2">
          <p className="text-sm">{`On the Pro Plan: ${Math.min(allowance.pro.used, allowance.pro.cap)} of ${allowance.pro.cap} AI steps used this month, more from ${formatSiteDate(allowance.pro.resetsAt)}. They can refine the Site as it is, whether or not it was built with the creator.`}</p>
        </div>
      ) : null}
      {creator.window ? (
        <>
          <p className="text-sm">{`${creator.window.free ? "Given free" : "Paid for"} on this Site: build and refine until ${formatSiteDate(creator.window.endsAt)}.`}</p>
          {allowance.creator ? <p className="text-sm">{`${Math.min(allowance.creator.used, allowance.creator.cap)} of ${allowance.creator.cap} steps used, at most ${allowance.hourCap} an hour.`}</p> : null}
        </>
      ) : (
        <>
          <p className="text-sm">
            {`A New Site's first design is free, with ${FREE_STEPS} AI steps to refine it. The design sprint costs ${CREATOR_PRICE} plus VAT, once, for ${CREATOR_DAYS} days of briefs here and refining: up to ${CREATOR_STEP_CAP} steps, ${CREATOR_STEPS_PER_HOUR} an hour.`}
          </p>
          {creator.bought ? <p className="text-sm">{`This Site's last ${CREATOR_DAYS} days with the creator have ended, so building again means paying again.`}</p> : null}
          {creator.waitingForPayment ? (
            <Notice>Waiting for Stripe to confirm the payment. Reload this page in a moment.</Notice>
          ) : buildAs === "free" ? (
            <form method="post" action={`${base}/buy`} className="grid gap-2">
              <p className="text-sm">{`Your Workspace has ${creator.freeCreatorsLeft} free ${creator.freeCreatorsLeft === 1 ? "build" : "builds"} of Design with AI left, to use on any Site.`}</p>
              <div>
                <Button type="submit">Use a free build on this Site</Button>
              </div>
            </form>
          ) : buildAs === "pay" ? (
            <form method="post" action={`${base}/buy`}>
              <Button type="submit">{`Pay ${CREATOR_PRICE} for Design with AI`}</Button>
            </form>
          ) : buildAs === "ask" ? (
            <form method="post" action={`${base}/ask`} className="grid gap-2">
              <p className="text-sm text-muted-foreground">Only a Workspace owner can pay. Asking emails your owners a link to this screen.</p>
              <div>
                <Button type="submit">Ask your owner to pay</Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">Payments aren&apos;t switched on yet on this copy of Band CMS.</p>
          )}
        </>
      )}
      <StepPacks allowance={allowance} buyAs={buyPacksAs} base={base} />
      {(allowance.pro || allowance.packs || allowance.free?.left) && allowance.next ? (
        <form method="post" action={`${base}/refine`}>
          <Button type="submit" variant="outline">
            Refine the Site as it is
          </Button>
        </form>
      ) : null}
    </section>
  );
}

/** Step packs (#217): the steps left in them, and the way to buy one (owners) or ask for one (Designers). */
function StepPacks({ allowance, buyAs, base }: { allowance: StepAllowance; buyAs: BuildAs; base: string }) {
  const { packs } = allowance;
  return (
    <div className="grid gap-2 border-t pt-3">
      <h3 className="text-sm font-semibold">Step packs</h3>
      <p className="text-sm">
        {packs
          ? `${packs.left} ${packs.left === 1 ? "step" : "steps"} left in this Site's packs${packs.expiresAt ? `, the oldest usable until ${formatSiteDate(packs.expiresAt)}` : ""}. `
          : ""}
        {`${STEP_PACK_STEPS} more AI steps cost ${STEP_PACK_PRICE} plus VAT, on any Plan. They are used after the creator's days and the Pro Plan's steps, and keep for ${STEP_PACK_MONTHS} months.`}
      </p>
      {buyAs === "pay" ? (
        <form method="post" action={`${base}/steps`}>
          <Button type="submit" variant="outline">{`Buy ${STEP_PACK_STEPS} steps for ${STEP_PACK_PRICE}`}</Button>
        </form>
      ) : buyAs === "ask" ? (
        <form method="post" action={`${base}/ask`}>
          <input type="hidden" name="buying" value="steps" />
          <Button type="submit" variant="outline">
            Ask your owner for more steps
          </Button>
        </form>
      ) : null}
    </div>
  );
}

/** What building did, from the build's redirect. */
function builtNotice(query: Partial<Record<"made" | "changed" | "skipped" | "theme", string>>) {
  const n = (value: string | undefined) => Number(value ?? 0) || 0;
  const pages = (count: number) => `${count} ${count === 1 ? "Page" : "Pages"}`;
  const parts = [`Built. ${pages(n(query.changed))} got new Drafts and ${pages(n(query.made))} were added unpublished.`];
  if (n(query.skipped) > 0) parts.push(`${pages(n(query.skipped))} were left out because another Page already uses the address.`);
  parts.push(query.theme === "same" ? "The look was already this, so it has no new version." : "The look has a new unpublished version.");
  parts.push("Check them, then publish the Pages and the look (on the Look screen) to show visitors.");
  return parts.join(" ");
}

/** How each reference site reached the creator, as its session lists it. */
const REFERENCE_STATUS: Record<ReferenceSiteSummary["status"], string> = {
  captured: "Screenshotted by Band CMS.",
  uploaded: "Your screenshots.",
  waiting: "Couldn't be opened: waiting for screenshots.",
  "left-out": "Left out.",
};

/** Up to three websites the Designer likes, each with what to take from it and, if they have them, their own screenshots. */
function ReferenceSitesFields({ error }: { error: string | null }) {
  return (
    <fieldset id="design-references" aria-describedby={[error ? "design-references-error" : "", "design-references-hint"].filter(Boolean).join(" ")} data-invalid={error ? "" : undefined} className={`${FIELD_GROUP} gap-4`}>
      <legend className="text-sm font-medium">Websites you like (optional)</legend>
      <p id="design-references-hint" className="text-sm text-muted-foreground">
        {`Up to ${REFERENCE_SITES_MAX} reference sites, by their full address. Band CMS takes desktop and phone screenshots of each for the AI to look at: only the pictures are used, for inspiration, and nothing is copied. If you already have screenshots, add up to ${REFERENCE_SHOTS_MAX} of your own instead.`}
      </p>
      {error ? (
        <p id="design-references-error" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {Array.from({ length: REFERENCE_SITES_MAX }, (_, i) => i + 1).map((n) => (
        <div key={n} className="grid gap-2 rounded-md border p-3">
          <Label htmlFor={`design-site${n}`}>{`Address of site ${n}`}</Label>
          <Input id={`design-site${n}`} name={`site${n}`} type="url" inputMode="url" autoComplete="url" placeholder="https://" />
          <Label htmlFor={`design-sitenote${n}`}>{`What to take from site ${n}`}</Label>
          <Input id={`design-sitenote${n}`} name={`sitenote${n}`} maxLength={BRIEF_NOTE_MAX_LENGTH} />
          <Label htmlFor={`design-siteshots${n}`}>{`Your screenshots of site ${n} (optional)`}</Label>
          <Input id={`design-siteshots${n}`} name={`siteshots${n}`} type="file" multiple accept={PICTURE_TYPES} />
        </div>
      ))}
    </fieldset>
  );
}

/** A reference site Band CMS couldn't open: the Designer uploads screenshots of it, or carries on without it. */
function WaitingReference({ sessionId, reference, base, problems }: { sessionId: string; reference: ReferenceSiteSummary; base: string; problems: ReturnType<typeof problemsFromQuery> }) {
  const prefix = `reference-${sessionId}`;
  const field = `reference${reference.number}`;
  const input = `${prefix}-${field}`;
  const error = problems.find((p) => p.field === field)?.message ?? null;
  const host = hostOf(reference.url);
  return (
    <FormChecks idPrefix={prefix} problems={problems.filter((p) => p.field === field)}>
      <div role="group" aria-labelledby={`${input}-heading`} className="grid gap-3 rounded-md border p-4">
        <h4 id={`${input}-heading`} className="font-semibold">{`Band CMS couldn't open ${host}`}</h4>
        <p className="text-sm">
          {`Some sites turn automated visits away. Upload up to ${REFERENCE_SHOTS_MAX} screenshots of it (a desktop and a phone one if you can), or carry on without it. The AI starts on your brief once every reference site is answered.`}
        </p>
        <form method="post" action={`${base}/${sessionId}/reference`} encType="multipart/form-data" noValidate className="grid gap-2" data-invalid={error ? "" : undefined}>
          <input type="hidden" name="number" value={reference.number} />
          <Label htmlFor={input}>{`Screenshots of ${host}`}</Label>
          <p id={`${input}-error`} className="text-sm font-medium text-destructive" hidden={!error}>
            {error}
          </p>
          <Input id={input} name="screenshots" type="file" multiple accept={PICTURE_TYPES} aria-invalid={error ? true : undefined} aria-describedby={error ? `${input}-error` : undefined} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" name="answer" value="screenshots">
              Use these screenshots
            </Button>
            <Button type="submit" name="answer" value="leave-out" variant="outline">
              {`Carry on without ${host}`}
            </Button>
          </div>
        </form>
      </div>
    </FormChecks>
  );
}

/** The pictures the AI can look at, for file pickers. */
const PICTURE_TYPES = "image/png,image/jpeg,image/webp,image/gif";

const hostOf = (url: string) => URL.parse(url)?.hostname ?? url;

/** Up to four images for the brief, each with a note. Inspiration only (ADR 0014). Plain fields, so they work without JavaScript. */
function BriefImagesFields({ error }: { error: string | null }) {
  return (
    <fieldset id="design-images" aria-describedby={[error ? "design-images-error" : "", "design-images-hint"].filter(Boolean).join(" ")} data-invalid={error ? "" : undefined} className={`${FIELD_GROUP} gap-4`}>
      <legend className="text-sm font-medium">Images (optional)</legend>
      <p id="design-images-hint" className="text-sm text-muted-foreground">
        {`Up to ${BRIEF_IMAGES_MAX} PNG, JPEG, WebP or GIF images, 5 MB each: posters, photos, artwork. Say what to take from each. They're only for inspiration, kept with the brief and never shown on the Site.`}
      </p>
      {error ? (
        <p id="design-images-error" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {Array.from({ length: BRIEF_IMAGES_MAX }, (_, i) => i + 1).map((n) => (
        <div key={n} className="grid gap-2 rounded-md border p-3">
          <Label htmlFor={`design-image${n}`}>{`Image ${n}`}</Label>
          <Input id={`design-image${n}`} name={`image${n}`} type="file" accept={PICTURE_TYPES} />
          <Label htmlFor={`design-note${n}`}>{`What to take from image ${n}`}</Label>
          <Input id={`design-note${n}`} name={`note${n}`} maxLength={BRIEF_NOTE_MAX_LENGTH} />
        </div>
      ))}
    </fieldset>
  );
}
