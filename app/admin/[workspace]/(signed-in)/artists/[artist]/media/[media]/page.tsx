import type { Metadata } from "next";
import Link from "next/link";
import { Field } from "@/admin/components/field";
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
import { artistForMedia, findMedia, formatSize, mediaUsage, needsAltText } from "@/media/media";

type Props = {
  params: Promise<{ workspace: string; artist: string; media: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string }>;
};

export const metadata: Metadata = { title: "Media" };

/** One media item: see it, rename it, give an image alt text, or delete it after seeing where it is used. */
export default async function MediaItemScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, media: mediaId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await artistForMedia(db, staff, artistId).catch(notFoundOnRefusal);
  const item = await findMedia(db, staff, artistId, mediaId).catch(notFoundOnRefusal);
  const usage = await mediaUsage(db, staff, artistId, mediaId);
  const library = adminPath(slug, `/artists/${artistId}/media`);
  const files = `${library}/${item.id}/file`;
  const error = workspaceErrorMessage(query.error);
  const errorOn = (name: string) => (error && query.field === name ? error : null);

  return (
    <>
      <PageHeader title={item.title} back={{ href: library, label: `${artist.name}: Media library` }}>
        {`${item.filename} · ${formatSize(item.size)}${item.width ? ` · ${item.width} × ${item.height} pixels` : ""}`}
      </PageHeader>

      {query.saved ? <Notice className="mb-6">Saved.</Notice> : null}
      <FormError message={error} className="mb-6" />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="overflow-hidden rounded-lg border bg-muted">
          {item.kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${files}/w${item.variants.filter((w) => w <= 1024).pop() ?? item.variants[0]}.webp`} alt={item.altText ?? ""} className="w-full" />
          ) : item.kind === "video" ? (
            <video controls preload="metadata" src={`${files}/original`} className="w-full">
              <a href={`${files}/original`}>Download the video</a>
            </video>
          ) : item.kind === "audio" ? (
            <audio controls preload="metadata" src={`${files}/original`} className="w-full p-4" />
          ) : (
            <p className="p-6">
              <a href={`${files}/original`} className="underline underline-offset-4">
                {`Download ${item.filename}`}
              </a>
            </p>
          )}
        </div>

        <SectionCard title="Details">
          <form method="post" action={`${library}/${item.id}/save`} className="grid gap-4">
            <Field id="media-title" label="Title" name="title" required maxLength={200} defaultValue={item.title} error={errorOn("title")} />
            {item.kind === "image" ? (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="media-altText">Alt text</Label>
                  <Textarea
                    id="media-altText"
                    name="altText"
                    rows={3}
                    maxLength={500}
                    defaultValue={item.altText ?? ""}
                    aria-describedby={["media-altText-hint", errorOn("altText") ? "media-altText-error" : ""].filter(Boolean).join(" ")}
                    aria-invalid={errorOn("altText") ? true : undefined}
                    autoFocus={!!errorOn("altText")}
                  />
                  <p id="media-altText-hint" className="text-sm text-muted-foreground">
                    Say what the image shows, for people who can&apos;t see it, such as &quot;The band on stage at the Ulster Hall&quot;.
                    {needsAltText(item) ? " This image has none yet." : ""}
                  </p>
                  {errorOn("altText") ? (
                    <p id="media-altText-error" className="text-sm font-medium text-destructive">
                      {errorOn("altText")}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <input id="media-decorative" name="decorative" type="checkbox" defaultChecked={item.decorative} className="size-4 accent-primary" />
                  <Label htmlFor="media-decorative">Decorative only: screen readers skip it</Label>
                </div>
              </>
            ) : null}
            <Button type="submit" variant="secondary" className="justify-self-start">
              Save details
            </Button>
          </form>
        </SectionCard>
      </div>

      <SectionCard title="Delete" className="mt-10 max-w-xl">
        {usage.length > 0 ? (
          <>
            <p className="text-sm">These Pages use it, and will stop showing it:</p>
            <ul className="list-disc pl-5 text-sm">
              {usage.map((page) => (
                <li key={page.pageId}>
                  <Link href={adminPath(slug, `/pages/${page.pageId}`)} className="underline underline-offset-4">
                    {`${page.siteName}: ${page.title} (${page.path})`}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No Page uses it.</p>
        )}
        <form method="post" action={`${library}/${item.id}/delete`}>
          <Button type="submit" variant="destructive">
            Delete for good
          </Button>
        </form>
      </SectionCard>
    </>
  );
}
