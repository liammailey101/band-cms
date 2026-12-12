import type { Metadata } from "next";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { FocalPointPicker } from "@/admin/components/focal-point-picker";
import { MediaUsageList } from "@/admin/components/media-usage-list";
import { TagField } from "@/admin/components/tag-field";
import { similarTagOf } from "@/admin/media-tag-form";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { artistForMedia, formatSize, mediaWithUsage, needsAltText } from "@/media/media";
import { listTags, tagsOfMedia } from "@/media/media-tags";
import { needsTags } from "@/media/tag-names";

type Props = {
  params: Promise<{ workspace: string; artist: string; media: string }>;
  searchParams: Promise<{ error?: string; field?: string; detail?: string; saved?: string; replaced?: string }>;
};

export const metadata: Metadata = { title: "Media" };

const KIND_WORDS = { image: "photo", video: "video", audio: "audio file", file: "file" } as const;

/** One media item: see it, rename and tag it, give an image alt text, or delete it after seeing where it is used. */
export default async function MediaItemScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, media: mediaId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await artistForMedia(db, staff, artistId).catch(notFoundOnRefusal);
  const { item, usage, content } = await mediaWithUsage(db, staff, artistId, mediaId).catch(notFoundOnRefusal);
  const [known, tagged] = await Promise.all([listTags(db, staff, artistId), tagsOfMedia(db, [item.id])]);
  const library = adminPath(slug, `/artists/${artistId}/media`);
  const files = `${library}/${item.id}/file`;
  // The file's version keeps a replaced file from showing as its cached old copy.
  const version = `?v=${item.fileVersion}`;
  const preview = item.kind === "image" ? `${files}/w${item.variants.filter((w) => w <= 1024).pop() ?? item.variants[0]}.webp${version}` : null;
  const error = workspaceErrorMessage(query.error);
  const errorOn = (name: string) => (error && query.field === name ? error : null);

  return (
    <>
      <PageHeader title={item.title} back={{ href: library, label: `${artist.name}: Media library` }}>
        {`${item.filename} · ${formatSize(item.size)}${item.width ? ` · ${item.width} × ${item.height} pixels` : ""}`}
      </PageHeader>

      {query.saved ? <Notice className="mb-6">{query.saved === "focal" ? "Focal point saved." : "Saved."}</Notice> : null}
      {query.replaced ? <Notice className="mb-6">File replaced. Everywhere it is used now shows the new one.</Notice> : null}
      <FormError message={error} className="mb-6" />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="overflow-hidden rounded-lg border bg-muted">
          {item.kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview!} alt={item.altText ?? ""} className="w-full" />
          ) : item.kind === "video" ? (
            <video controls preload="metadata" src={`${files}/original${version}`} className="w-full">
              <a href={`${files}/original${version}`}>Download the video</a>
            </video>
          ) : item.kind === "audio" ? (
            <audio controls preload="metadata" src={`${files}/original${version}`} className="w-full p-4" />
          ) : (
            <p className="p-6">
              <a href={`${files}/original${version}`} className="underline underline-offset-4">
                {`Download ${item.filename}`}
              </a>
            </p>
          )}
        </div>

        <SectionCard title="Details">
          <form method="post" action={`${library}/${item.id}/save`} className="grid gap-4">
            <Field id="media-title" label="Title" name="title" required maxLength={200} defaultValue={item.title} error={errorOn("title")} />
            <TagField
              id="media-tags"
              label={needsTags(item.kind) ? "Tags" : "Tags (optional)"}
              hint="Words to find it by, such as live, 1979 or press. Photos and videos need at least one."
              initial={tagged.get(item.id) ?? []}
              known={known}
              error={errorOn("tags")}
              similar={similarTagOf(query)}
            />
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
                <Field
                  id="media-caption"
                  label="Caption"
                  name="caption"
                  maxLength={300}
                  defaultValue={item.caption}
                  error={errorOn("caption")}
                  hint="Optional. Shown under the image where a Component shows captions, such as Press photos."
                />
                <Field
                  id="media-credit"
                  label="Credit"
                  name="credit"
                  maxLength={200}
                  defaultValue={item.credit}
                  error={errorOn("credit")}
                  hint="Optional. Who took it, such as Sam Lee. Shown as Photo: Sam Lee where a Component shows credits."
                />
              </>
            ) : null}
            <Button type="submit" variant="secondary" className="justify-self-start">
              Save details
            </Button>
          </form>
        </SectionCard>
      </div>

      {item.kind === "image" ? (
        <SectionCard title="Focal point" className="mt-10 max-w-xl">
          <FocalPointPicker action={`${library}/${item.id}/focal`} src={preview!} x={item.focalX} y={item.focalY} error={errorOn("focal")} />
        </SectionCard>
      ) : null}

      <SectionCard title="Replace file" className="mt-10 max-w-xl">
        <form method="post" action={`${library}/${item.id}/replace`} encType="multipart/form-data" className="grid gap-3">
          <Field
            id="media-replace"
            label={`New ${KIND_WORDS[item.kind]}`}
            name="file"
            type="file"
            required
            error={errorOn("file")}
            hint="Everywhere this is used shows the new file instead. Its title, tags and alt text stay; check the alt text still fits."
          />
          <Button type="submit" variant="secondary" className="justify-self-start">
            Replace file
          </Button>
        </form>
      </SectionCard>

      <SectionCard title="Delete" className="mt-10 max-w-xl">
        <div className="grid gap-2">
          <MediaUsageList slug={slug} artistId={item.artistId} usage={usage} content={content} lead="These use it, and will stop showing it if it is deleted:" />
        </div>
        <Button asChild variant="destructive-outline" className="mt-4">
          <Link href={`${library}/${item.id}/delete`}>Delete…</Link>
        </Button>
      </SectionCard>
    </>
  );
}
