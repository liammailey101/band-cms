import type { Metadata } from "next";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { MAX_REDIRECTS_LENGTH } from "@/sites/redirects";
import { redirectsForDesign } from "@/sites/site-redirects";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<{ error?: string; field?: string; detail?: string; saved?: string }>;
};

export const metadata: Metadata = { title: "Redirects" };

/**
 * The Site's redirects: a previous site's addresses and where each now
 * goes. Live on save. Designers of the Site's Artist and owners only.
 */
export default async function SiteRedirectsScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const error = workspaceErrorMessage(query.error);
  const lineNote = query.detail && /^\d+$/.test(query.detail) ? ` The problem is near line ${query.detail}.` : "";
  const fieldError = error && query.field === "redirects" ? `${error}${lineNote}` : null;
  const { staff } = await requireStaff(slug);
  const { site, redirects } = await redirectsForDesign(getDb(), staff, siteId).catch(notFoundOnRefusal);

  return (
    <>
      <PageHeader title={`${site.name}: Redirects`} back={{ href: adminPath(slug, `/sites/${site.id}`), label: "Pages" }} />
      {query.saved ? <Notice className="mb-6">Saved. The redirects are live.</Notice> : null}
      <FormError message={error && !fieldError ? error : null} className="mb-6" />

      <SectionCard title="Old addresses">
        <p className="max-w-prose text-sm text-muted-foreground">
          Keep a previous site&apos;s addresses working: each sends visitors, and search engines, on to where it is now. A Page or Content item at
          the same address wins. A Content item whose URL name changes keeps its old addresses by itself.
        </p>
        <form method="post" action={adminPath(slug, `/sites/${site.id}/redirects/save`)} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="redirects">Redirects</Label>
            <Textarea
              id="redirects"
              name="redirects"
              rows={16}
              maxLength={MAX_REDIRECTS_LENGTH}
              spellCheck={false}
              className="font-mono text-sm"
              defaultValue={redirects}
              aria-describedby={fieldError ? "redirects-hint redirects-error" : "redirects-hint"}
              aria-invalid={fieldError ? true : undefined}
              autoFocus={!!fieldError}
            />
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
          </div>
          <Button type="submit" className="justify-self-start">
            Save redirects
          </Button>
        </form>
      </SectionCard>
    </>
  );
}
