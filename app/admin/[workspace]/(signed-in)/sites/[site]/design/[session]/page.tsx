import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { AimField, AimPreviewFrame } from "@/admin/components/aim-preview";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { TextAreaField } from "@/admin/components/text-area-field";
import { WorkingButton } from "@/admin/components/working-button";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { siteAddress } from "@/admin/paths";
import { accessToArtist, roleAllows } from "@/admin/permissions";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { siteDesignCheck } from "@/ai/design-check-gate";
import { DESIGN_PREVIEW_PREFIX, designDraftsToken } from "@/ai/design-preview";
import { plainFailure } from "@/ai/page-checks";
import { aimableParts, aimLabel } from "@/ai/design-aim";
import { STEP_PACK_STEPS, type StepAllowance } from "@/ai/creator-purchase";
import { configuredDesignModel } from "@/ai/design-sessions";
import { designStepsFor, STEP_PICTURES_MAX, STEP_SUGGESTION_MAX_LENGTH, type DesignStepSummary } from "@/ai/design-steps";
import { formatSiteDate, formatSiteDateTime } from "@/content/dates";
import type { DesignCheck, ProfileProposal } from "@/db/schema";
import { getDb } from "@/db/client";
import { siteDrafts } from "@/page-builder/page-builder";
import { platformDomain } from "@/routing/platform-domain";
import { findBaseTemplate } from "@/templates/base-templates";

type Props = {
  params: Promise<{ workspace: string; site: string; session: string }>;
  searchParams: Promise<Partial<Record<"error" | "field" | "detail" | "step" | "step-failed" | "undone" | "to" | "checked" | "profile" | "built", string>>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Refine with AI", await searchParams) };
}

const FAILURES = {
  refused: "The AI declined this suggestion, so nothing changed. Try putting it differently.",
  failed: "No usable answer came back, so nothing changed. Try again; if it keeps happening, tell us.",
  changed: "The Theme's CSS was changed by hand while the creator worked, so nothing changed rather than lose that edit. Send the suggestion again.",
} as const;

/**
 * Refining a Site built with Design with AI (#211): the Site as its Drafts
 * hold it, beside a chat of steps. Each suggestion is one step straight into
 * the Drafts and an unpublished Theme version; any step can be gone back to.
 * Nothing goes live until the Designer publishes the Pages and the Theme.
 */
export default async function RefineScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId, session: sessionId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const { site, session, direction, steps, allowance } = await designStepsFor(getDb(), staff, siteId, sessionId).catch(notFoundOnRefusal);
  const ready = configuredDesignModel() !== null;
  const problems = problemsFromQuery(query);
  const otherError = problems.find((p) => !p.field)?.message ?? null;
  const base = adminPath(slug, `/sites/${siteId}/design/${sessionId}`);
  const siteOrigin = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());
  const preview = `${siteOrigin}${DESIGN_PREVIEW_PREFIX}/${designDraftsToken(sessionId, new Date())}`;
  const parts = aimableParts(await siteDrafts(getDb(), siteId));
  const check = await siteDesignCheck(getDb(), siteId);
  const access = await accessToArtist(getDb(), staff, site.artistId);
  const may = { openNews: roleAllows(access, "edit-content"), acceptProfile: roleAllows(access, "edit-live-content") };
  const working = steps.some((s) => s.status === "working");
  const inPlace = steps.filter((s) => s.status === "done" && !s.undone);
  const notice = query.built
    ? "Built: the new Site's Pages are Drafts and its look an unpublished Theme version. Nothing is live until you publish them."
    : query.step
    ? `Step ${query.step} is in the Drafts. The preview shows it.`
    : query["step-failed"]
      ? FAILURES[steps.find((s) => String(s.number) === query["step-failed"])?.failure ?? "failed"]
      : query.undone
        ? Number(query.undone) > 0
          ? `Went back to ${query.to === "0" ? "how the Site was built" : `step ${query.to}`}: ${query.undone} ${query.undone === "1" ? "step" : "steps"} undone.`
          : "Nothing to undo."
        : query.checked
          ? CHECKED[query.checked as DesignCheck["state"]] ?? null
          : query.profile === "accepted"
            ? "The proposed text is saved to the Artist's profile, live on every Site."
            : query.profile === "declined"
              ? "Profile text declined: the profile is as it was."
              : null;
  const templateName = direction ? (findBaseTemplate(direction.templateId)?.name ?? direction.templateId) : null;

  return (
    <>
      <PageHeader title={`${site.name}: Refine with AI`} back={{ href: adminPath(slug, `/sites/${siteId}/design`), label: `${site.name}: Design with AI` }}>
        {`${session.refinesSite ? "Refining the Site as it is" : `Built from Direction ${direction?.number ?? "?"}${templateName ? ` on ${templateName}` : ""}`}. Each suggestion is one step, straight into the Site's Drafts and an unpublished Theme version. Publish the Pages and the Theme when you're happy.`}
      </PageHeader>

      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      {otherError ? (
        <p role="alert" className="mb-6 font-medium text-destructive">
          {otherError}
        </p>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(22rem,28rem)_1fr]">
        <section aria-labelledby="steps-heading" className="grid content-start gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="steps-heading" className="text-lg font-semibold">
              Steps
            </h2>
          </div>
          <StepsMeter allowance={allowance} />
          <p className="whitespace-pre-line rounded-md bg-muted p-3 text-sm">{`Brief: ${session.brief}`}</p>
          <DesignCheckPanel check={check} base={base} working={working} canAsk={ready} />
          {steps.length === 0 ? <p className="text-sm text-muted-foreground">No steps yet. Say what to change below.</p> : null}
          <ol id="steps" className="grid gap-3">
            {steps.map((step) => (
              <StepItem key={step.number} step={step} base={base} newsBase={adminPath(slug, `/artists/${site.artistId}/news`)} may={may} canGoBack={!working && inPlace.some((s) => s.number > step.number) && step.status === "done" && !step.undone} />
            ))}
          </ol>
          {!working && inPlace.length > 0 ? (
            <form method="post" action={`${base}/undo`}>
              <input type="hidden" name="to" value="0" />
              <Button type="submit" variant="outline">
                Go back to how it was built
              </Button>
            </form>
          ) : null}
          <p className="text-sm text-muted-foreground">Going back puts the Pages those steps changed back as they were before them, including any hand edits made to those Pages since.</p>

          {!ready ? (
            <Notice>Design with AI is not set up yet on this copy of Band CMS, so suggestions can&apos;t be sent.</Notice>
          ) : working ? (
            <Notice>The creator is working on the last suggestion. Reload this page in a minute to see it.</Notice>
          ) : allowance.paused ? (
            <Notice>{pausedMessage(allowance)}</Notice>
          ) : (
            <FormChecks idPrefix="step" problems={problems.filter((p) => p.field === "suggestion" || p.field === "pictures" || p.field === "aim")}>
              <form id="suggestion" method="post" action={`${base}/step`} encType="multipart/form-data" noValidate className="grid gap-4">
                <TextAreaField
                  id="step-suggestion"
                  name="suggestion"
                  label="What should change?"
                  hint={`Such as "make the header darker" or "more space between gigs". Changes you make by hand in the Page builder or Theme are kept.`}
                  maxLength={STEP_SUGGESTION_MAX_LENGTH}
                  rows={4}
                  error={problems.find((p) => p.field === "suggestion")?.message ?? null}
                />
                <AimField parts={parts} siteOrigin={new URL(siteOrigin).origin} error={problems.find((p) => p.field === "aim")?.message ?? null} />
                <PicturesField error={problems.find((p) => p.field === "pictures")?.message ?? null} />
                <WorkingButton working="Working on it. This can take a minute or two; keep this page open.">Send</WorkingButton>
              </form>
            </FormChecks>
          )}
        </section>

        <section aria-labelledby="preview-heading" className="grid content-start gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="preview-heading" className="text-lg font-semibold">
              Live preview
            </h2>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href={preview} target="_blank" rel="noreferrer">
                  Open in a new tab<span className="sr-only"> (the home Page preview)</span>
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={adminPath(slug, `/sites/${siteId}`)}>Pages</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={adminPath(slug, `/sites/${siteId}/theme`)}>Theme</Link>
              </Button>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">The home Page as the Drafts hold it, with sample content wherever the Artist has none yet. Click a part to aim your next suggestion at it; links don&apos;t go anywhere here. Other Pages: preview them from Pages.</p>
          <AimPreviewFrame src={`${preview}/aim`} title="Live preview of the home Page's Draft: click a part to aim your next suggestion at it" />
        </section>
      </div>
    </>
  );
}

const CHECKED = {
  passed: "Checked again: no accessibility problems found.",
  failed: "Checked again: there are still accessibility problems to fix. They're listed below.",
  unchecked: "The accessibility check couldn't run. Try again in a minute; if it keeps happening, tell us.",
} as const;

/** Fixing what the check found, as a suggestion the creator can act on. */
function fixSuggestion(check: DesignCheck) {
  return `Fix these accessibility problems: ${check.failures.map(plainFailure).join(" ")}`.slice(0, STEP_SUGGESTION_MAX_LENGTH);
}

/** Steps used of the creator's days (#215) and of the Pro Plan's month (#216), each as words with a bar beside them. */
function StepsMeter({ allowance }: { allowance: StepAllowance }) {
  const meters = [
    ...(allowance.free ? [{ key: "free", used: allowance.free.used, cap: allowance.free.cap, words: "free steps used", after: "" }] : []),
    ...(allowance.creator ? [{ key: "creator", used: allowance.creator.used, cap: allowance.creator.cap, words: "steps used", after: `, until ${formatSiteDate(allowance.creator.endsAt)}` }] : []),
    ...(allowance.pro ? [{ key: "pro", used: allowance.pro.used, cap: allowance.pro.cap, words: "Pro steps used this month", after: `, more from ${formatSiteDate(allowance.pro.resetsAt)}` }] : []),
  ];
  if (meters.length === 0 && !allowance.packs) return null;
  const freeLeft = allowance.free ? Math.max(0, allowance.free.cap - allowance.free.used) : 0;
  return (
    <div id="steps-used" className="grid gap-3">
      {allowance.free ? <p className="text-sm font-medium">{`${freeLeft} free ${freeLeft === 1 ? "step" : "steps"} left`}</p> : null}
      {allowance.packs ? <p className="text-sm">{`${allowance.packs.left} ${allowance.packs.left === 1 ? "step" : "steps"} left in step packs`}</p> : null}
      {meters.map(({ key, used, cap, words, after }) => {
        const shown = Math.min(used, cap);
        return (
          <div key={key} className="grid gap-1.5">
            <p className="text-sm">
              {`${shown} of ${cap} ${words}`}
              <span className="text-muted-foreground">{after}</span>
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full bg-primary" style={{ width: `${(shown / cap) * 100}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Why steps are paused, and what starts them again. */
function pausedMessage({ paused, resumesAt, hourCap, pro }: StepAllowance) {
  const more = ` A Workspace owner can buy a step pack of ${STEP_PACK_STEPS} more on the Design with AI screen. You can still change the Pages and Theme by hand.`;
  switch (paused) {
    case "hourly":
      return `Paused: this Site has taken ${hourCap} steps in the last hour, the most for now. Steps start again at ${resumesAt ? formatSiteDateTime(resumesAt) : "the end of the hour"}.`;
    case "pro-used-up":
      return `Paused: this Site has used this month's Pro steps. They start again on ${pro ? formatSiteDate(pro.resetsAt) : "the 1st of next month"}.${more}`;
    case "packs-used-up":
      return `Paused: this Site has used all the steps in its step packs.${more}`;
    case "used-up":
      return `Paused: this Site has used all its steps with the AI site creator.${more}`;
    case "ended":
      return `Paused: this Site's 30 days with the AI site creator have ended.${more}`;
    case "free-used-up":
      return `Paused: this Site has used its free AI steps. A Workspace owner can buy the design sprint, or a step pack of ${STEP_PACK_STEPS}, on the Design with AI screen. You can still change the Pages and Theme by hand.`;
    case "not-bought":
    default:
      return "Paused: this Site has no AI steps. A Workspace owner can pay for Design with AI, or buy a step pack, on the Design with AI screen.";
  }
}

/**
 * The design's last accessibility check (#213): WCAG 2.2 AA at desktop and
 * phone width on each Page, after every step. While anything fails, the
 * Pages and Theme can't be published.
 */
function DesignCheckPanel({ check, base, working, canAsk }: { check: DesignCheck | null; base: string; working: boolean; canAsk: boolean }) {
  const when = check ? formatSiteDateTime(new Date(check.checkedAt)) : null;
  return (
    <section id="design-check" aria-labelledby="design-check-heading" className="grid gap-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="design-check-heading" className="font-semibold">
          Accessibility check
        </h3>
        {check?.state === "passed" ? <Badge variant="success">Passed</Badge> : check?.state === "failed" ? <Badge variant="destructive">{`${check.failures.length} to fix`}</Badge> : <Badge variant="muted">Not checked</Badge>}
      </div>
      {check?.state === "passed" ? (
        <p className="text-sm">{`No WCAG 2.2 AA problems found on any Page, at desktop or phone width, with sample content (${when}).`}</p>
      ) : check?.state === "failed" ? (
        <>
          <p className="text-sm">{`The creator couldn't fix these (${when}). The Pages and Theme can't be published until they're fixed:`}</p>
          <ul className="grid list-disc gap-1 pl-5 text-sm">
            {check.failures.map((failure) => (
              <li key={`${failure.path} ${failure.view} ${failure.rule}`}>{plainFailure(failure)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm">{check ? `The check couldn't run (${when}), so this design can't be published yet.` : "This design hasn't been checked yet, so it can't be published yet."}</p>
      )}
      {working ? null : (
        <div className="flex flex-wrap gap-2">
          {check?.state === "failed" && canAsk ? (
            <form method="post" action={`${base}/step`} encType="multipart/form-data">
              <input type="hidden" name="suggestion" value={fixSuggestion(check)} />
              <WorkingButton working="Working on it. This can take a minute or two; keep this page open.">Ask the creator to fix these</WorkingButton>
            </form>
          ) : null}
          <form method="post" action={`${base}/check`}>
            <WorkingButton variant="outline" working="Checking every Page. This can take a minute.">
              Check again
            </WorkingButton>
          </form>
        </div>
      )}
    </section>
  );
}

function StepItem({ step, base, newsBase, may, canGoBack }: { step: DesignStepSummary; base: string; newsBase: string; may: { openNews: boolean; acceptProfile: boolean }; canGoBack: boolean }) {
  return (
    <li id={`step-${step.number}`} className="grid gap-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{`Step ${step.number}`}</h3>
        {step.status === "working" ? <Badge variant="warning">Working</Badge> : null}
        {step.status === "failed" ? <Badge variant="muted">Nothing changed</Badge> : null}
        {step.undone ? <Badge variant="muted">Undone</Badge> : null}
        <span className="text-sm text-muted-foreground">{[step.createdBy, formatSiteDateTime(step.createdAt)].filter(Boolean).join(", ")}</span>
      </div>
      <p className="whitespace-pre-line text-sm">
        <span className="font-medium">You: </span>
        {step.suggestion}
      </p>
      {step.aim ? <p className="text-sm text-muted-foreground">{`Aimed at: ${aimLabel(step.aim)}`}</p> : null}
      {step.fileNames.length > 0 ? <p className="text-sm text-muted-foreground">{`Pictures: ${step.fileNames.join(", ")}`}</p> : null}
      {step.status === "done" ? (
        <p className="whitespace-pre-line text-sm">
          <span className="font-medium">Creator: </span>
          {step.reply}
        </p>
      ) : step.status === "failed" ? (
        <p className="text-sm">{FAILURES[step.failure ?? "failed"]}</p>
      ) : null}
      {step.newsPosts.length > 0 ? (
        <div className="text-sm">
          <p>{`News posts it wrote, as unpublished Drafts for ${may.openNews ? "you or an Editor" : "an Editor or owner"} to check and publish in News (going back to an earlier step leaves them):`}</p>
          <ul className="list-disc pl-5">
            {step.newsPosts.map((post) => (
              <li key={post.id}>
                {may.openNews ? (
                  <Link href={`${newsBase}/${post.id}`} className="underline underline-offset-4">
                    {post.title}
                  </Link>
                ) : (
                  post.title
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {step.profileProposal ? <ProfileProposalCard step={step.number} proposal={step.profileProposal} base={base} canAccept={may.acceptProfile && !step.undone} /> : null}
      {canGoBack ? (
        <form method="post" action={`${base}/undo`}>
          <input type="hidden" name="to" value={step.number} />
          <Button type="submit" variant="outline" size="sm">
            Go back to here<span className="sr-only">{` (after step ${step.number})`}</span>
          </Button>
        </form>
      ) : null}
    </li>
  );
}

/**
 * Artist profile text the creator proposed (#214). The profile goes live on
 * save, so it changes only when someone who may edit it accepts.
 */
function ProfileProposalCard({ step, proposal, base, canAccept }: { step: number; proposal: ProfileProposal; base: string; canAccept: boolean }) {
  const parts = [
    ["Short bio", proposal.shortBio],
    ["Genre", proposal.genre],
    ["Long bio", proposal.longBio],
  ].filter((part): part is [string, string] => part[1] !== null);
  return (
    <div className="grid gap-2 rounded-md bg-muted p-3 text-sm">
      <p className="font-medium">Proposed Artist profile text</p>
      <dl className="grid gap-1">
        {parts.map(([label, text]) => (
          <div key={label}>
            <dt className="font-medium">{label}</dt>
            <dd className="whitespace-pre-line">{text}</dd>
          </div>
        ))}
      </dl>
      {proposal.answer ? (
        <p>{proposal.answer === "accepted" ? "Accepted: it is on the Artist's profile." : "Declined: the profile was left as it was."}</p>
      ) : (
        <>
          <p>{`The profile is live on every Site as soon as it is saved, so nothing changes unless someone who may edit it accepts this.${canAccept ? " Accepting replaces those parts of the profile as they are now." : " Ask an Editor or owner to accept it here if you want it."}`}</p>
          <div className="flex flex-wrap gap-2">
            {!canAccept ? null : (
              <form method="post" action={`${base}/profile`}>
                <input type="hidden" name="step" value={step} />
                <input type="hidden" name="answer" value="accept" />
                <Button type="submit" size="sm">
                  Accept and save to the profile<span className="sr-only">{` the profile text from step ${step}`}</span>
                </Button>
              </form>
            )}
            <form method="post" action={`${base}/profile`}>
              <input type="hidden" name="step" value={step} />
              <input type="hidden" name="answer" value="decline" />
              <Button type="submit" size="sm" variant="outline">
                Decline<span className="sr-only">{` the profile text from step ${step}`}</span>
              </Button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}

function PicturesField({ error }: { error: string | null }) {
  return (
    <div data-invalid={error ? "" : undefined} className={FIELD_GROUP}>
      <Label htmlFor="step-pictures">Pictures (optional)</Label>
      <p id="step-pictures-hint" className="text-sm text-muted-foreground">
        {`Up to ${STEP_PICTURES_MAX} PNG, JPEG, WebP or GIF pictures, 5 MB each, to show what you mean. They're only looked at, not kept.`}
      </p>
      {error ? (
        <p id="step-pictures-error" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <Input
        id="step-pictures"
        name="pictures"
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,image/gif"
        aria-describedby={[error ? "step-pictures-error" : "", "step-pictures-hint"].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
      />
    </div>
  );
}
