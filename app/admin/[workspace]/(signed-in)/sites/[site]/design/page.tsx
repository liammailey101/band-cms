import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { designPreviewToken } from "@/ai/design-preview";
import {
  configuredDesignModel,
  DESIGN_BRIEF_MAX_LENGTH,
  designSessionsFor,
  MIX_REQUEST_MAX_LENGTH,
  type DesignDirectionSummary,
  type DesignSessionSummary,
} from "@/ai/design-sessions";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { DESIGN_PREVIEW_PREFIX } from "@/sites/resolve-path";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Partial<Record<"error" | "field" | "detail" | "session" | "mixed" | "mix-failed" | "built", string>>>;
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
  const ready = configuredDesignModel() !== null;
  const problems = problemsFromQuery(query);
  const fieldError = (field: string) => problems.find((p) => p.field === field)?.message ?? null;
  const otherError = problems.find((p) => !p.field)?.message ?? null;
  const base = adminPath(slug, `/sites/${siteId}/design`);
  const siteOrigin = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());
  const now = new Date();
  const previewOf = (direction: DesignDirectionSummary) => `${siteOrigin}${DESIGN_PREVIEW_PREFIX}/${designPreviewToken(direction.id, now)}`;
  const notice = query.built
    ? "Built. The Site's Pages now have Drafts and its Theme has a new unpublished version. Check them, then publish the Pages and the Theme to show visitors."
    : query.mixed
      ? `Mixed: direction ${query.mixed} is below.`
      : query["mix-failed"]
        ? "No usable mix came back this time. Try asking differently."
        : null;

  return (
    <>
      <PageHeader title={`${site.name}: Design with AI`} back={{ href: adminPath(slug, `/sites/${siteId}`), label: `${site.name}: Pages` }}>
        Describe the Site you want and the AI site creator offers three Design directions. Building from one changes only Drafts.
      </PageHeader>

      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      {otherError ? (
        <p role="alert" className="mb-6 font-medium text-destructive">
          {otherError}
        </p>
      ) : null}

      {!ready ? (
        <Notice className="mb-6">Design with AI is not set up yet on this copy of Band CMS, so briefs can&apos;t be sent. Everything else works as usual.</Notice>
      ) : (
        <FormChecks idPrefix="design" problems={problems.filter((p) => p.field === "brief")}>
          <form id="brief" method="post" action={`${base}/start`} noValidate className="mb-10 grid max-w-3xl gap-4">
            <TextField
              id="design-brief"
              name="brief"
              label="Design brief"
              hint="The band, the feel you're after, colours, fonts, Sites you admire and what you like about them. Plain words are fine."
              maxLength={DESIGN_BRIEF_MAX_LENGTH}
              rows={8}
              error={fieldError("brief")}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit">Offer three directions</Button>
              <p className="text-sm text-muted-foreground">This can take a few minutes. Keep this page open.</p>
            </div>
          </form>
        </FormChecks>
      )}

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
            base={base}
            previewOf={previewOf}
            ready={ready}
            mixError={query.session === session.id ? fieldError("instruction") : null}
          />
        ))}
      </section>
    </>
  );
}

function SessionCard({
  session,
  isNew,
  base,
  previewOf,
  ready,
  mixError,
}: {
  session: DesignSessionSummary;
  isNew: boolean;
  base: string;
  previewOf: (direction: DesignDirectionSummary) => string;
  ready: boolean;
  mixError: string | null;
}) {
  const heading = `design-${session.id}-heading`;
  return (
    <article id={`design-${session.id}`} aria-labelledby={heading} className="grid gap-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={heading} className="font-semibold">{`Brief of ${formatSiteDateTime(session.createdAt)}`}</h3>
        {isNew ? <Badge>Latest</Badge> : null}
        {session.createdBy ? <span className="text-sm text-muted-foreground">{session.createdBy}</span> : null}
      </div>
      <p className="whitespace-pre-line text-sm">{session.brief}</p>
      {session.directions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{session.failure ? FAILURES[session.failure] : "Still working, or stopped before it finished."}</p>
      ) : (
        <>
          <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,24rem),1fr))]">
            {session.directions.map((direction) => (
              <DirectionCard key={direction.id} sessionId={session.id} direction={direction} preview={previewOf(direction)} base={base} built={session.builtDirectionId === direction.id} />
            ))}
          </ul>
          {ready && session.mixesLeft > 0 ? (
            <form id={`mix-${session.id}`} method="post" action={`${base}/${session.id}/mix`} noValidate className="grid max-w-3xl gap-3">
              <TextField
                id={`mix-${session.id}-instruction`}
                name="instruction"
                label="Ask for a mix"
                hint={`Say what to take from which direction, such as "the fonts of 2 with the colours of 1". ${session.mixesLeft} more ${session.mixesLeft === 1 ? "mix" : "mixes"} for this brief.`}
                maxLength={MIX_REQUEST_MAX_LENGTH}
                rows={2}
                error={mixError}
              />
              <Button type="submit" variant="secondary" className="justify-self-start">
                Mix
              </Button>
            </form>
          ) : null}
        </>
      )}
    </article>
  );
}

function DirectionCard({ sessionId, direction, preview, base, built }: { sessionId: string; direction: DesignDirectionSummary; preview: string; base: string; built: boolean }) {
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
        <iframe src={preview} title={`${name} home page preview`} tabIndex={-1} loading="lazy" inert className="pointer-events-none h-[960px] w-[1280px] origin-top-left scale-[0.3] border-0" />
      </div>
      {direction.mixRequest ? <p className="text-sm text-muted-foreground">{`Asked for: ${direction.mixRequest}`}</p> : null}
      <p className="text-sm">{direction.summary}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href={preview} target="_blank" rel="noreferrer">
            Preview<span className="sr-only">{` ${name} (opens in a new tab)`}</span>
          </Link>
        </Button>
        <form method="post" action={`${base}/${sessionId}/${direction.id}/build`}>
          <Button type="submit">
            Build the Site from this<span className="sr-only">{` (${name})`}</span>
          </Button>
        </form>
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

function TextField({ id, name, label, hint, maxLength, rows, error }: { id: string; name: string; label: string; hint: string; maxLength: number; rows: number; error: string | null }) {
  return (
    <div data-invalid={error ? "" : undefined} className="grid gap-2 data-[invalid]:border-l-4 data-[invalid]:border-destructive data-[invalid]:pl-3">
      <Label htmlFor={id}>{label}</Label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <Textarea id={id} name={name} rows={rows} maxLength={maxLength} aria-describedby={[`${id}-hint`, error ? `${id}-error` : ""].filter(Boolean).join(" ")} aria-invalid={error ? true : undefined} />
    </div>
  );
}
