import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageView } from "@/components/page-view";
import { getRequestedPage } from "@/sites/current-site";

type Props = { params: Promise<{ path?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await getRequestedPage((await params).path);
  return { title: page?.title ?? "Not found" };
}

/** Every Site's every Page: the host name picks the Site, the path picks the Page. */
export default async function SitePage({ params }: Props) {
  const page = await getRequestedPage((await params).path);
  if (!page) notFound();
  return <PageView page={page} />;
}
