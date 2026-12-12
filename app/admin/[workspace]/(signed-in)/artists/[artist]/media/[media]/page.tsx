import type { Metadata } from "next";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { FocalPointPicker } from "@/admin/components/focal-point-picker";
import { MEDIA_DETAILS_FIELDS, MediaDetailsForm } from "@/admin/components/media-details-form";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { MediaUsageList } from "@/admin/components/media-usage-list";
import { similarTagOf } from "@/media/tag-names";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { artistForMedia, formatSize, mediaWithUsage } from "@/media/media";
import { listTags, tagsOfMedia } from "@/media/media-tags";

type Props = {
  params: Promise<{ workspace: string; artist: string; media: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; detail?: string; saved?: string; replaced?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Media", await searchParams) };
}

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
  const problems = problemsFromQuery(query);
  // The details form shows its own problems in an error summary; the others (focal point, replace file) show theirs here.
  const error = problems.some((p) => (MEDIA_DETAILS_FIELDS as readonly string[]).includes(p.field)) ? null : workspaceErrorMessage(query.error);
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
          <MediaDetailsForm
            action={`${library}/${item.id}/save`}
            item={item}
            tags={tagged.get(item.id) ?? []}
            known={known}
            problems={problems}
            similar={similarTagOf(query)}
          />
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
