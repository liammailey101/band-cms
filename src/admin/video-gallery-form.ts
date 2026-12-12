import { GALLERY_MESSAGES } from "@/admin/forms/messages";
import type { SettingsField } from "@/components/definition";
import { CAPTIONS_CONTENT_TYPE, type VideoGalleryDraftInput } from "@/content/video-galleries";
import { EMBED_SOURCE_NAMES, watchUrl } from "@/content/video-links";
import type { Db } from "@/db/client";
import type { GalleryVideo, VideoGalleryDraft } from "@/db/schema";
import { listMedia, loadArtistMedia, PICKER_PAGE } from "@/media/media";
import type { EditorVideo } from "./components/video-list-editor";
import { adminPath } from "./paths";
import type { Actor } from "./permissions";
import { field } from "./request-context";

/** The Video gallery form's own fields; its videos have their own editor. */
export const VIDEO_GALLERY_FIELDS: SettingsField[] = [
  { name: "title", label: "Title", kind: "text", check: "title", count: "title" },
  { name: "date", label: "Date", kind: "date", check: "requiredDate", messages: GALLERY_MESSAGES, hint: "When the videos were made, such as the gig's date." },
  { name: "description", label: "Description", kind: "textarea", hint: "Optional, up to 2,000 characters. Gallery lists show it under the title." },
  { name: "cover", label: "Cover", kind: "media", accept: "image", hint: "Optional: the picture gallery lists show for it." },
  { name: "slug", label: "URL name", kind: "text", check: "slug", hint: "Lower-case letters, numbers and hyphens. Leave empty to make one from the title." },
];

export const NEW_VIDEO_GALLERY_FIELDS = VIDEO_GALLERY_FIELDS.filter((f) => f.name === "title" || f.name === "date");

export function videoGalleryFormValues(draft: VideoGalleryDraft): Record<string, string> {
  return { title: draft.title, date: draft.date, description: draft.description, cover: draft.cover ?? "", slug: draft.slug };
}

/** What a Remove checkbox posts for a video: its source and ref, which together say which video it is. */
export function videoKey(video: { source: string; ref: string }) {
  return `${video.source}:${video.ref}`;
}

/** The posted Video gallery form: videos in order (less those ticked Remove), plus links and uploads to add. */
export function videoGalleryInput(form: FormData): VideoGalleryDraftInput {
  const all = (name: string) => form.getAll(name).map((value) => (typeof value === "string" ? value : ""));
  const removed = new Set(all("videoRemove"));
  const [sources, refs, titles, descriptions, dates, captions] = [
    all("videoSource"),
    all("videoRef"),
    all("videoTitle"),
    all("videoDescription"),
    all("videoDate"),
    all("videoCaptions"),
  ];
  return {
    title: field(form, "title"),
    slug: field(form, "slug"),
    date: field(form, "date"),
    description: field(form, "description"),
    cover: field(form, "cover"),
    videos: sources
      .map((source, i) => ({ source, ref: refs[i] ?? "", title: titles[i] ?? "", description: descriptions[i] ?? "", date: dates[i] ?? "", captions: captions[i] ?? "" }))
      .filter((video) => !removed.has(videoKey(video))),
    addLinks: field(form, "addLinks"),
    addUploads: all("addUpload"),
  };
}

/**
 * What the gallery screen shows: each video with where it comes from and a
 * link to it; the library's WebVTT files to choose as captions for uploads;
 * and the library's other videos to add, newest first.
 */
export async function videoGalleryEditorData(db: Db, actor: Actor, workspaceSlug: string, artistId: string, videos: GalleryVideo[]) {
  const libraryPath = adminPath(workspaceSlug, `/artists/${artistId}/media`);
  const [found, libraryVideos, files] = await Promise.all([
    loadArtistMedia(db, artistId, videos.filter((v) => v.source === "upload").map((v) => v.ref)),
    listMedia(db, actor, artistId, { filter: { type: "video" }, page: PICKER_PAGE }).then((found) => found.items),
    listMedia(db, actor, artistId, { filter: { type: "file" }, page: PICKER_PAGE }).then((found) => found.items),
  ]);
  const editorVideos: EditorVideo[] = videos.map((video) => {
    if (video.source !== "upload") {
      return { ...video, date: video.date ?? "", captions: "", removeKey: videoKey(video), label: `${EMBED_SOURCE_NAMES[video.source]} video ${video.ref}`, href: watchUrl({ source: video.source, ref: video.ref }) };
    }
    const item = found.get(video.ref);
    return {
      ...video,
      date: video.date ?? "",
      captions: video.captions ?? "",
      removeKey: videoKey(video),
      label: item ? `Uploaded: ${item.title}` : "Deleted from the media library",
      href: `${libraryPath}/${video.ref}`,
    };
  });
  const inGallery = new Set(videos.filter((v) => v.source === "upload").map((v) => v.ref));
  const addable = libraryVideos.filter((item) => !inGallery.has(item.id)).map((item) => ({ id: item.id, title: item.title }));
  const captionFiles = files.filter((item) => item.contentType === CAPTIONS_CONTENT_TYPE).map((item) => ({ id: item.id, title: `${item.title} (${item.filename})` }));
  return { videos: editorVideos, addable, captionFiles, libraryPath };
}
