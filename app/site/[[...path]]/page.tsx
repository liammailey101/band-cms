import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageView } from "@/components/page-view";
import { getRequestedPage } from "@/sites/current-site";

type Props = { params: Promise<{ path?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const requested = await getRequestedPage((await params).path);
  if (!requested) return { title: "Not found" };
  const { page, isPreview } = requested;
  return {
    title: page.seoTitle ?? page.title,
    description: page.seoDescription ?? undefined,
    // Previews are private: keep them out of search engines and away from referrers.
    ...(isPreview ? { robots: { index: false, follow: false }, referrer: "no-referrer" as const } : {}),
  };
}

/** Every Site's every Page: the host name picks the Site, the path picks the Page (or a private preview). */
export default async function SitePage({ params }: Props) {
  const requested = await getRequestedPage((await params).path);
  if (!requested) notFound();
  return <PageView page={requested.page} />;
}
