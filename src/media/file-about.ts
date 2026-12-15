import type { ResolvedMedia } from "../components/media";

/**
 * What a download is, said beside its link so visitors know before they
 * start it: its type and size, such as "PDF, 176 KB" or, for a press photo
 * (served as its largest WebP copy), "WebP, 2400 × 1600 pixels".
 */

/** The file's type from its name's extension, or else from its content type: "PDF", "ZIP". */
function fileType(filename: string, contentType: string) {
  const extension = /\.([a-z0-9]{1,5})$/i.exec(filename)?.[1];
  return (extension ?? contentType.split("/").at(-1)?.split(/[+.;-]/)[0] ?? "file").toUpperCase();
}

function fileSize(bytes: number) {
  const kb = bytes / 1024;
  return kb < 1024 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

export function fileAbout(file: { filename: string; contentType: string; size: number }) {
  return `${fileType(file.filename, file.contentType)}, ${fileSize(file.size)}`;
}

/** A press photo's download: the largest copy its srcSet lists, at the photo's shape. */
export function photoDownloadAbout(image: Pick<ResolvedMedia, "srcSet" | "width" | "height">) {
  const largest = Number(/(\d+)w$/.exec(image.srcSet.trim())?.[1] ?? image.width ?? 0);
  if (!largest || !image.width || !image.height) return "WebP";
  return `WebP, ${largest} × ${Math.round((largest * image.height) / image.width)} pixels`;
}
