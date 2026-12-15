import type { ResolvedMedia } from "../components/media";

/**
 * What a download is, said beside its link so visitors know before they
 * start it: its type and size, such as "PDF, 176 KB" or, for a press photo
 * (served as its largest WebP copy), "WebP, 2400 × 1600 pixels".
 */

/** The file's type from its name's extension, or else from a plain content type ("application/pdf"): "PDF", "ZIP"; "File" when neither says. */
function fileType(filename: string, contentType: string) {
  const extension = /\.([a-z0-9]{1,5})$/i.exec(filename)?.[1] ?? /^[a-z]+\/([a-z0-9]{2,5})$/i.exec(contentType)?.[1];
  return extension ? extension.toUpperCase() : "File";
}

function fileSize(bytes: number) {
  const kb = bytes / 1024;
  return kb < 1024 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

export function fileAbout(file: { filename: string; contentType: string; size: number }) {
  return `${fileType(file.filename, file.contentType)}, ${fileSize(file.size)}`;
}

/** A press photo's download, its `src`: a resized WebP copy ("/w2400.webp"), at the photo's shape. */
export function photoDownloadAbout(image: Pick<ResolvedMedia, "src" | "width" | "height">) {
  const width = Number(/\/w(\d+)\.webp(\?|$)/.exec(image.src)?.[1] ?? 0);
  if (!width || !image.width || !image.height) return "Image";
  return `WebP, ${width} × ${Math.round((width * image.height) / image.width)} pixels`;
}
