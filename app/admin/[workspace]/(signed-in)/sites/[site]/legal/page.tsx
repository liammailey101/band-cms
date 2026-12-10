import type { Metadata } from "next";
import { headers } from "next/headers";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { LEGAL_DOCUMENTS, LEGAL_PATHS, LEGAL_TITLES, legalForDesign } from "@/sites/site-legal";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string }>;
};

export const metadata: Metadata = { title: "Privacy and cookies" };

function TextareaField({ id, name, label, hint, defaultValue, maxLength, error }: { id: string; name: string; label: string; hint: string; defaultValue: string; maxLength: number; error: string | null }) {
  const describedBy = error ? `${id}-hint ${id}-error` : `${id}-hint`;
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} name={name} rows={3} defaultValue={defaultValue} maxLength={maxLength} aria-describedby={describedBy} aria-invalid={error ? true : undefined} autoFocus={!!error} />
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Who runs the Site and how to reach them, for the privacy notice, cookie
 * page and accessibility statement every Site shows, and the services
 * found on its live Pages. Designers of the Site's Artist and owners only.
 */
export default async function SiteLegalScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const error = workspaceErrorMessage(query.error);
  const errorOn = (name: string) => (error && query.field === name ? error : null);
  const { staff } = await requireStaff(slug);
  const { site, settings, info } = await legalForDesign(getDb(), staff, siteId).catch(notFoundOnRefusal);
  const address = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());

  return (
    <>
      <PageHeader title={`${site.name}: Privacy and cookies`} back={{ href: adminPath(slug, `/sites/${site.id}`), label: "Pages" }} />
      {query.saved ? <Notice className="mb-6">Saved. The Site&apos;s privacy, cookie and accessibility pages now use these details.</Notice> : null}
      <FormError message={error && !query.field ? error : null} className="mb-6" />

      <div className="grid gap-6">
        <SectionCard title="Who runs this Site">
          <p className="max-w-prose text-sm text-muted-foreground">
            Every Site has a privacy notice, a cookie page and an accessibility statement, written from these details and the services its live
            Pages use. They are always up to date, so there is nothing to publish. A Page of your own at the same address replaces one.
          </p>
          <form method="post" action={adminPath(slug, `/sites/${site.id}/legal/save`)} className="grid max-w-xl gap-4">
            <Field
              id="legal-ownerName"
              name="ownerName"
              label="Name of who runs it"
              hint={`Who is responsible for visitors' data, such as the management company. Until you set it, the pages name ${info.ownerName}.`}
              defaultValue={settings.ownerName}
              maxLength={200}
              error={errorOn("ownerName")}
            />
            <Field
              id="legal-contactEmail"
              name="contactEmail"
              type="email"
              label="Contact email"
              hint="For visitors' privacy requests and accessibility problems."
              defaultValue={settings.contactEmail}
              maxLength={320}
              error={errorOn("contactEmail")}
            />
            <TextareaField
              id="legal-postalAddress"
              name="postalAddress"
              label="Postal address"
              hint="Optional."
              defaultValue={settings.postalAddress}
              maxLength={500}
              error={errorOn("postalAddress")}
            />
            <TextareaField
              id="legal-otherServices"
              name="otherServices"
              label="Other services"
              hint="Services the Site uses that Band CMS can't see, one per line, such as Mailchimp: sends the newsletter."
              defaultValue={settings.otherServices}
              maxLength={2000}
              error={errorOn("otherServices")}
            />
            <Button type="submit" className="justify-self-start">
              Save
            </Button>
          </form>
        </SectionCard>

        <SectionCard title="Services found on this Site">
          {info.services.length > 0 ? (
            <ul className="grid gap-1 text-sm">
              {info.services.map((service) => (
                <li key={service.name}>
                  <span className="font-medium">{service.name}</span>
                  {service.purpose ? `: ${service.purpose}` : ""}
                  {service.consent ? " Loads only once a visitor allows cookies." : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None besides hosting.</p>
          )}
        </SectionCard>

        <SectionCard title="The pages">
          <ul className="grid gap-1 text-sm">
            {LEGAL_DOCUMENTS.map((document) => (
              <li key={document}>
                <a href={`${address}${LEGAL_PATHS[document].slice(1)}`} className="underline underline-offset-4">
                  {LEGAL_TITLES[document]}
                </a>
              </li>
            ))}
          </ul>
        </SectionCard>
      </div>
    </>
  );
}
