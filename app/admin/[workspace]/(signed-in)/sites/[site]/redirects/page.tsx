import type { Metadata } from "next";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { MAX_REDIRECTS_LENGTH } from "@/sites/redirects";
import { redirectsForDesign } from "@/sites/site-redirects";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; detail?: string; saved?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Redirects", await searchParams) };
}

/**
 * The Site's redirects: a previous site's addresses and where each now
 * goes. Live on save. Designers of the Site's Artist and owners only.
 */
export default async function SiteRedirectsScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const lineNote = query.detail && /^\d+$/.test(query.detail) ? ` The problem is near line ${query.detail}.` : "";
  // The one field's id is plain "redirects"; its problem says which line.
  const problems = problemsFromQuery(query).map((p) => (p.field === "redirects" ? { ...p, message: `${p.message}${lineNote}`, id: "redirects" } : p));
  const fieldError = problems.find((p) => p.field === "redirects")?.message ?? null;
  const { staff } = await requireStaff(slug);
  const { site, redirects } = await redirectsForDesign(getDb(), staff, siteId).catch(notFoundOnRefusal);

  return (
    <>
      <PageHeader title={`${site.name}: Redirects`} back={{ href: adminPath(slug, `/sites/${site.id}`), label: "Pages" }} />
      <FormChecks idPrefix="redirects" problems={problems}>
        {query.saved ? <Notice className="mb-6">Saved. The redirects are live.</Notice> : null}

        <SectionCard title="Old addresses">
          <p className="max-w-prose text-sm text-muted-foreground">
            Keep a previous site&apos;s addresses working: each sends visitors, and search engines, on to where it is now. A Page or Content item at
            the same address wins. A Content item whose URL name changes keeps its old addresses by itself.
          </p>
          <form method="post" action={adminPath(slug, `/sites/${site.id}/redirects/save`)} noValidate className="grid gap-4">
            <div data-invalid={fieldError ? "" : undefined} className={FIELD_GROUP}>
              <Label htmlFor="redirects">Redirects</Label>
              <div id="redirects-hint" className="grid gap-1 text-sm text-muted-foreground">
                <p>One a line: the old address, |, then where it goes. Lines starting with # are notes.</p>
                <p>
                  <code>/discography | /music</code> sends one address. <code>/gallery/{"{slug}"} | /photos/{"{slug}"}</code> keeps a part:{" "}
                  <code>{"{name}"}</code> stands for one part. <code>/about/* | /</code> takes everything under an address.{" "}
                  <code>/articles/{"{slug}"} | news</code> goes to the News post with that URL name, wherever it is now.{" "}
                  <code>/merch | https://shop.example.com</code> goes to another website.
                </p>
              </div>
              {fieldError ? (
                <p id="redirects-error" className="text-sm font-medium text-destructive">
                  {fieldError}
                </p>
              ) : null}
              <Textarea
                id="redirects"
                name="redirects"
                rows={16}
                maxLength={MAX_REDIRECTS_LENGTH}
                spellCheck={false}
                className="font-mono text-sm"
                defaultValue={redirects}
                aria-describedby={fieldError ? "redirects-error redirects-hint" : "redirects-hint"}
                aria-invalid={fieldError ? true : undefined}
              />
            </div>
            <Button type="submit" className="justify-self-start">
              Save redirects
            </Button>
          </form>
        </SectionCard>
      </FormChecks>
    </>
  );
}
