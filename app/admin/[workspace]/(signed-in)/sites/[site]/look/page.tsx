import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { CHECKED, DesignCheckPanel } from "@/admin/components/design-check-panel";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { currentDesignCheck } from "@/ai/design-check-gate";
import { DESIGN_PREVIEW_PREFIX, designDraftsToken } from "@/ai/design-preview";
import { lookPreviewSessionId } from "@/ai/look-check";
import { openAsksOnSite } from "@/ai/creator-asks";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { SAVED_THEME_NAME_MAX, savedThemesFor } from "@/themes/saved-themes";
import { themeForDesign } from "@/themes/themes";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Partial<Record<"error" | "field" | "detail" | "page" | "checked" | keyof typeof NOTICES, string>>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Look", await searchParams) };
}

const NOTICES = {
  saved: "Saved as a new version. Run the accessibility check, then publish to show it to visitors.",
  unchanged: "Nothing had changed, so no new version was saved.",
  published: "Look published. Visitors now see it.",
  restored: "Earlier version restored as the newest. Publish to show it to visitors.",
  "saved-theme-saved": "Saved to the Workspace. Other Sites can now start from this look.",
  "saved-theme-replaced": "Saved look updated. Sites that already used it keep their own look.",
  "saved-theme-applied": "Saved look copied in as a new version. Preview it, then publish to show it to visitors.",
  "saved-theme-deleted": "Saved look deleted. Sites that used it keep their own look.",
  preview: "The preview is ready.",
} as const;

/**
 * A Site's Look (#298, replacing the Theme screen): its current look in a
 * desktop and phone preview (Drafts and the newest version), ways to change
 * it (refine with AI; the CSS by hand behind Advanced), the accessibility
 * check that gates publishing, versions and publishing, and Saved looks.
 * No colour or font pickers: the look is the AI site creator's CSS (ADR 0011,
 * ADR 0014). Designers of the Site's Artist and owners only.
 */
export default async function LookScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const theme = await themeForDesign(db, staff, siteId).catch(notFoundOnRefusal);
  const [saved, check, sessionId, waiting] = await Promise.all([
    savedThemesFor(db, staff, siteId, await pageRequestFor(db, staff.id, "saved-themes", query)),
    currentDesignCheck(db, siteId),
    lookPreviewSessionId(db, siteId),
    openAsksOnSite(db, siteId),
  ]);
  const problems = problemsFromQuery(query).map((p) => (p.field === "name" ? { ...p, id: "saved-theme-name" } : p));
  const noticeKey = (Object.keys(NOTICES) as (keyof typeof NOTICES)[]).find((key) => query[key]);
  const notice = noticeKey ? NOTICES[noticeKey] : query.checked ? (CHECKED[query.checked as keyof typeof CHECKED] ?? null) : null;
  const base = adminPath(slug, `/sites/${siteId}/look`);
  const siteOrigin = siteAddress(adminOrigin(await headers()), theme.site.subdomain, platformDomain());
  const preview = sessionId ? `${siteOrigin}${DESIGN_PREVIEW_PREFIX}/${designDraftsToken(sessionId, new Date())}` : null;

  return (
    <>
      <PageHeader title={`${theme.site.name}: Look`} back={{ href: adminPath(slug, `/sites/${siteId}`), label: `${theme.site.name}: Pages` }}>
        {theme.hasUnpublished ? "Saved changes not yet published." : theme.publishedVersion ? `Version ${theme.publishedVersion} is live.` : "The plain default look is live."}
      </PageHeader>
      <FormChecks idPrefix="look" problems={problems}>
        {notice ? <Notice className="mb-6">{notice}</Notice> : null}

        {waiting.length > 0 ? (
          <section aria-labelledby="look-waiting-heading" className="mb-8 grid gap-3 rounded-md border border-warning/50 p-4">
            <h2 id="look-waiting-heading" className="text-lg font-semibold">
              Waiting on you
            </h2>
            <p className="text-sm text-muted-foreground">The AI site creator asked you something during a step. It carries on once you answer, send what it asked for, or let it choose.</p>
            <ul className="grid gap-2 text-sm">
              {waiting.map((ask) => (
                <li key={`${ask.sessionId}-${ask.stepNumber}-${ask.number}`}>
                  <Link href={adminPath(slug, `/sites/${siteId}/design/${ask.sessionId}#step-${ask.stepNumber}`)} className="underline underline-offset-4">
                    {`${ask.kind === "file" ? "Photo wanted" : "Question"} in step ${ask.stepNumber}`}
                  </Link>
                  {`: ${ask.text}`}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="look-preview-heading" className="mb-8 grid gap-3">
          <h2 id="look-preview-heading" className="text-lg font-semibold">
            How it looks now
          </h2>
          <p className="text-sm text-muted-foreground">The home Page with every unpublished change, at desktop and phone widths.</p>
          {preview ? (
            <>
          {/* Small pictures; the link below opens the preview to use. */}
          <div className="flex flex-wrap items-start gap-4" aria-hidden="true">
            <div className="h-[300px] w-[400px] max-w-full overflow-hidden rounded border bg-muted">
              <iframe src={preview} title="The home Page on a desktop" tabIndex={-1} loading="lazy" inert className="pointer-events-none h-[960px] w-[1280px] origin-top-left scale-[0.3125] border-0" />
            </div>
            <div className="h-[300px] w-[146px] overflow-hidden rounded border bg-muted">
              <iframe src={preview} title="The home Page on a phone" tabIndex={-1} loading="lazy" inert className="pointer-events-none h-[800px] w-[390px] origin-top-left scale-[0.375] border-0" />
            </div>
          </div>
          <p>
            <a href={preview} target="_blank" rel="noreferrer" className="underline underline-offset-4">
              Open the preview<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </p>
            </>
          ) : (
            <form method="post" action={`${base}/preview`}>
              <Button type="submit" variant="outline">
                Show the preview
              </Button>
            </form>
          )}
        </section>

        <SectionCard title="Change the look">
          <p className="text-sm text-muted-foreground">Say what to change and the AI site creator does it, one step at a time, into the Drafts and a new unpublished version. Or start again with the New Site wizard: its directions keep the Site's addresses and Content, and nothing changes live until you publish.</p>
          <div className="flex flex-wrap items-center gap-3">
            <form method="post" action={adminPath(slug, `/sites/${siteId}/design/refine`)}>
              <Button type="submit">Refine with AI</Button>
            </form>
            <form method="post" action={`${base}/redesign`}>
              <Button type="submit" variant="outline">
                Redesign with the New Site wizard
              </Button>
            </form>
            <Link href={adminPath(slug, `/sites/${siteId}/design`)} className="text-sm underline underline-offset-4">
              Design with AI: steps, the design sprint and step packs
            </Link>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Advanced</summary>
            <p className="mt-2">
              <Link href={`${base}/css`} className="underline underline-offset-4">
                Edit the CSS by hand
              </Link>
              {" "}
              <span className="text-muted-foreground">for small fixes. A hand edit needs the accessibility check before it can be published.</span>
            </p>
          </details>
        </SectionCard>

        <div className="mt-8 grid gap-4">
          <DesignCheckPanel check={check} checkAction={`${base}/check`} stepAction={null} working={false} headingLevel="h2" />
          <div className="flex flex-wrap items-center gap-3">
            <form method="post" action={`${base}/publish`}>
              <input type="hidden" name="version" value={theme.versions[0]?.number ?? ""} />
              <Button type="submit" disabled={!theme.hasUnpublished}>
                Publish the look
              </Button>
            </form>
            <p className="text-sm text-muted-foreground">Publishing shows the newest version to visitors. Pages publish on their own screens.</p>
          </div>
        </div>

        <section id="saved-themes" aria-labelledby="saved-themes-heading" className="mt-10 grid gap-4 rounded-lg border bg-card p-4">
          <h2 id="saved-themes-heading" className="text-lg font-semibold">
            Saved looks
          </h2>
          <p className="text-sm text-muted-foreground">
            Keep this look in the Workspace to start other Sites from it. Starting from one copies it, so changing a Saved look later never changes a Site.
          </p>
          {saved.total > 0 ? (
            <div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Name</TableHead>
                    <TableHead scope="col">Saved from</TableHead>
                    <TableHead scope="col">By</TableHead>
                    <TableHead scope="col">Last saved</TableHead>
                    <TableHead scope="col">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {saved.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">{item.name}</TableCell>
                      <TableCell>{item.savedFrom ?? "A deleted Site"}</TableCell>
                      <TableCell>{item.savedBy ?? "Former Staff"}</TableCell>
                      <TableCell>{item.updatedAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" })}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-start gap-2">
                          <form method="post" action={`${base}/saved/${item.id}/apply`}>
                            <Button type="submit" variant="outline" size="sm">
                              Start from this<span className="sr-only">{`: ${item.name}`}</span>
                            </Button>
                          </form>
                          {item.canChange ? (
                            <details>
                              <summary className="cursor-pointer rounded-md px-2 py-1 text-sm text-destructive">
                                Delete…<span className="sr-only">{` ${item.name}`}</span>
                              </summary>
                              <form method="post" action={`${base}/saved/${item.id}/delete`} className="mt-2">
                                <Button type="submit" variant="destructive" size="sm">
                                  {`Delete ${item.name} for good`}
                                </Button>
                              </form>
                            </details>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={`/sites/${siteId}/look`} anchor="saved-themes" list="saved-themes" paged={saved} noun={["Saved look", "Saved looks"]} className="mt-3" />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">The Workspace has no Saved looks yet.</p>
          )}
          <form method="post" action={`${base}/saved`} noValidate className="grid max-w-xl gap-4">
            <Field
              id="saved-theme-name"
              label="Save this look as"
              name="name"
              required
              maxLength={SAVED_THEME_NAME_MAX}
              hint="A name for the Workspace, such as Dark stage. Saves the look as last saved here, published or not."
              error={problems.find((p) => p.field === "name")?.message ?? null}
              summarised
            />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="replace" className="size-4 accent-primary" />
              Replace a Saved look with the same name
            </label>
            <Button type="submit" variant="secondary" className="justify-self-start">
              Save to Workspace
            </Button>
          </form>
        </section>

        <SectionCard title="Versions" className="mt-10">
          {theme.versions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No saved versions yet. The Site uses the plain default look.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Version</TableHead>
                  <TableHead scope="col">Saved</TableHead>
                  <TableHead scope="col">By</TableHead>
                  <TableHead scope="col">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {theme.versions.map((version, index) => (
                  <TableRow key={version.number}>
                    <TableCell className="font-medium">
                      {`Version ${version.number} `}
                      {version.isPublished ? <Badge variant="secondary">Live</Badge> : null}
                    </TableCell>
                    <TableCell>{version.createdAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" })}</TableCell>
                    <TableCell>{version.createdBy ?? "Former Staff"}</TableCell>
                    <TableCell>
                      {index > 0 ? (
                        <form method="post" action={`${base}/versions/${version.number}/restore`}>
                          <Button type="submit" variant="outline" size="sm">
                            Restore<span className="sr-only">{` version ${version.number}`}</span>
                          </Button>
                        </form>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SectionCard>
      </FormChecks>
    </>
  );
}
