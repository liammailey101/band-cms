import type { Metadata } from "next";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { configuredDesignModel, DESIGN_BRIEF_MAX_LENGTH, designSessionsFor } from "@/ai/design-sessions";
import { getDb } from "@/db/client";
import { formatSiteDateTime } from "@/content/dates";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Partial<Record<"error" | "field" | "detail" | "session", string>>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Design with AI", await searchParams) };
}

const FAILURES = {
  refused: "The AI declined this brief, so no design came back. Try describing the Site differently.",
  failed: "No usable design came back this time. Try again; if it keeps happening, tell us.",
} as const;

/**
 * The AI site creator (#207): a Designer writes a Design brief and gets back
 * one design, a Base template with the Site's whole look as CSS, to preview
 * with sample content. Nothing changes on the Site. Designers of the Site's
 * Artist and owners only.
 */
export default async function DesignScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const { site, sessions } = await designSessionsFor(getDb(), staff, siteId).catch(notFoundOnRefusal);
  const ready = configuredDesignModel() !== null;
  const problems = problemsFromQuery(query);
  const briefError = problems.find((p) => p.field === "brief")?.message ?? null;
  const otherError = problems.find((p) => p.field !== "brief")?.message ?? null;
  const base = adminPath(slug, `/sites/${siteId}/design`);

  return (
    <>
      <PageHeader title={`${site.name}: Design with AI`} back={{ href: adminPath(slug, `/sites/${siteId}`), label: `${site.name}: Pages` }}>
        Describe the Site you want and the AI site creator designs it: a Base template and the whole look. Nothing changes on the Site.
      </PageHeader>

      {!ready ? (
        <Notice className="mb-6">Design with AI is not set up yet on this copy of Band CMS, so briefs can&apos;t be sent. Everything else works as usual.</Notice>
      ) : (
        <FormChecks idPrefix="design" problems={problems.filter((p) => p.field === "brief")}>
          {otherError ? (
            <p role="alert" className="mb-6 font-medium text-destructive">
              {otherError}
            </p>
          ) : null}
          <form id="brief" method="post" action={`${base}/start`} noValidate className="mb-10 grid max-w-3xl gap-4">
            <div data-invalid={briefError ? "" : undefined} className="grid gap-2 data-[invalid]:border-l-4 data-[invalid]:border-destructive data-[invalid]:pl-3">
              <Label htmlFor="design-brief">Design brief</Label>
              <p id="design-brief-hint" className="text-sm text-muted-foreground">
                The band, the feel you&apos;re after, colours, fonts, Sites you admire and what you like about them. Plain words are fine.
              </p>
              {briefError ? (
                <p id="design-brief-error" className="text-sm font-medium text-destructive">
                  {briefError}
                </p>
              ) : null}
              <Textarea
                id="design-brief"
                name="brief"
                rows={8}
                maxLength={DESIGN_BRIEF_MAX_LENGTH}
                aria-describedby={["design-brief-hint", briefError ? "design-brief-error" : ""].filter(Boolean).join(" ")}
                aria-invalid={briefError ? true : undefined}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit">Create a design</Button>
              <p className="text-sm text-muted-foreground">This can take a few minutes. Keep this page open.</p>
            </div>
          </form>
        </FormChecks>
      )}

      <section aria-labelledby="designs-heading" className="grid gap-4">
        <h2 id="designs-heading" className="text-lg font-semibold">
          Designs
        </h2>
        {sessions.length === 0 ? <p className="text-sm text-muted-foreground">No designs yet.</p> : null}
        {sessions.map((session) => (
          <article
            key={session.id}
            id={`design-${session.id}`}
            aria-labelledby={`design-${session.id}-heading`}
            className="grid gap-3 rounded-lg border bg-card p-4"
            data-current={query.session === session.id ? "" : undefined}
          >
            <div className="flex flex-wrap items-center gap-2">
              <h3 id={`design-${session.id}-heading`} className="font-semibold">
                {session.design ? `Design on ${session.templateName ?? "a Base template"}` : "No design"}
              </h3>
              {query.session === session.id ? <Badge>New</Badge> : null}
              <span className="text-sm text-muted-foreground">{`${formatSiteDateTime(session.createdAt)}${session.createdBy ? ` · ${session.createdBy}` : ""}`}</span>
            </div>
            <p className="whitespace-pre-line text-sm">
              <span className="font-medium">Brief: </span>
              {session.brief}
            </p>
            {session.design ? (
              <>
                <p>{session.design.summary}</p>
                <form method="post" action={`${base}/${session.id}/preview`} target="_blank">
                  <Button type="submit" variant="outline">
                    Preview the home Page<span className="sr-only"> of this design (opens in a new tab)</span>
                  </Button>
                </form>
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">The CSS it wrote</summary>
                  <pre tabIndex={0} aria-label="The CSS it wrote" className="mt-2 max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">{session.design.css}</pre>
                </details>
              </>
            ) : session.failure ? (
              <p className="text-sm text-muted-foreground">{FAILURES[session.failure]}</p>
            ) : (
              <p className="text-sm text-muted-foreground">Still working, or stopped before it finished.</p>
            )}
          </article>
        ))}
      </section>
    </>
  );
}
