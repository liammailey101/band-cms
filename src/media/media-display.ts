/** Words and formats the media library shows in the browser and on the server alike (no server-only imports). */

/** The files the media library's upload forms offer to choose (the server checks the bytes itself). */
export const MEDIA_FILE_ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/flac,audio/mp4,application/pdf,application/zip,text/vtt,.vtt";

/** The upload forms' tag field words: one batch gets the same tags. */
export const UPLOAD_TAGS_LABEL = "Tags for these files";
export const UPLOAD_TAGS_HINT = "Words to find them by, such as live, 1979 or press. Photos and videos need at least one. You can change each file's tags after.";

/** A file size as people read it: "820 KB", "3.4 MB". */
export function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
