import type { Metadata } from "next";
import { headers } from "next/headers";
import { Notice } from "@/admin/components/notice";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { SectionCard } from "@/admin/components/section-card";
import { SitePagesHeader } from "@/admin/components/site-pages-header";
import { siteAddress } from "@/admin/paths";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { siteForDesign } from "@/page-builder/page-builder";
import { platformDomain } from "@/routing/platform-domain";
import { mainSiteOf } from "@/sites/main-site";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<{ main?: string; error?: string; field?: string; detail?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Pages: Settings", await searchParams) };
}

/** The Settings tab of a Site's Pages screen: whether it is its Artist's Main Site. Designers of the Site's Artist and owners only. */
export default async function SiteSettingsScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const site = await siteForDesign(db, staff, siteId).catch(notFoundOnRefusal);
  const mainSite = await mainSiteOf(db, site.artistId);
  const isMain = mainSite?.id === site.id;
  const problem = problemsFromQuery(query)[0]?.message ?? null;
  const address = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());

  return (
    <>
      <SitePagesHeader slug={slug} site={site} address={address} tab="settings" />
      <SectionCard title="Main Site" className="max-w-xl">
        {problem ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {problem}
          </p>
        ) : null}
        {query.main ? <Notice>{`${site.name} is now ${site.artistName}'s Main Site.`}</Notice> : null}
        <p className="text-sm text-muted-foreground">
          {isMain
            ? `This is ${site.artistName}'s Main Site. Social posts link to items here unless a post says otherwise.`
            : `${site.artistName}'s Main Site is ${mainSite?.name ?? "another Site"}. Social posts link to items there unless a post says otherwise.`}
        </p>
        {isMain ? null : (
          <form method="post" action={adminPath(slug, `/sites/${site.id}/main`)}>
            <Button type="submit" variant="secondary">
              Make this the Main Site
            </Button>
          </form>
        )}
      </SectionCard>
    </>
  );
}
