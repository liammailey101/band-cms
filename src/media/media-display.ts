/** Words and formats the media library shows in the browser and on the server alike (no server-only imports). */

import type { MediaKind } from "@/db/schema";

/** What an upload form offers to choose (the server checks the bytes itself), and the line that says so. */
export type UploadKinds = { accept: string; says: string };

/** Uploads of one kind, for a media browser choosing that kind; captions are WebVTT files only. */
export const UPLOAD_KINDS: Record<MediaKind | "captions", UploadKinds> = {
  image: { accept: "image/jpeg,image/png,image/webp,image/gif,image/avif", says: "JPEG, PNG, WebP, GIF or AVIF images up to 25 MB." },
  video: { accept: "video/mp4,video/webm,video/quicktime", says: "MP4, WebM or QuickTime video up to 250 MB." },
  audio: { accept: "audio/mpeg,audio/wav,audio/flac,audio/mp4", says: "MP3, WAV, FLAC or M4A audio up to 100 MB." },
  file: { accept: "application/pdf,application/zip,text/vtt,.vtt", says: "PDF, ZIP or captions files up to 50 MB." },
  captions: { accept: "text/vtt,.vtt", says: "WebVTT captions files (.vtt) up to 50 MB." },
};

/** Every file the media library's upload forms offer to choose. */
export const MEDIA_FILE_ACCEPT = (["image", "video", "audio", "file"] as const).map((kind) => UPLOAD_KINDS[kind].accept).join(",");

/** Uploads of any kind, as the media library takes them. */
export const ANY_UPLOAD: UploadKinds = {
  accept: MEDIA_FILE_ACCEPT,
  says: "Images up to 25 MB, video up to 250 MB, audio up to 100 MB, PDF, ZIP or captions up to 50 MB.",
};

/** The upload forms' tag field words: one batch gets the same tags. */
export const UPLOAD_TAGS_LABEL = "Tags for these files";
export const UPLOAD_TAGS_HINT = "Words to find them by, such as live, 1979 or press. Photos and videos need at least one. You can change each file's tags after.";

/** A file size as people read it: "820 KB", "3.4 MB". */
export function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
