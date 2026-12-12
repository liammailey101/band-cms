import { WorkspaceError, type WorkspaceErrorCode } from "../admin/workspace-error";

/** Checks shared by Content forms: dates, lines of text and links. */

/** The longest a gallery's or a video's description may be. */
export const MAX_DESCRIPTION = 2000;

/** "2026-12-10" that names a real day. */
export function isRealDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** Text typed one item per line → the non-empty lines, trimmed; refused past `maxLines` or `maxLength`. */
export function linesOf(text: string, limits: { maxLines: number; maxLength: number }, error: WorkspaceErrorCode, field: string) {
  const found = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (found.length > limits.maxLines || found.some((line) => line.length > limits.maxLength)) throw new WorkspaceError(error, field);
  return found;
}

/** Whether `link` is an https address (or, with `sitePaths`, a path on the Site such as /photos/belfast-1979). */
export function isLink(link: string, { sitePaths = false } = {}) {
  return link.length <= 500 && (/^https:\/\/[^\s"<>]+$/.test(link) || (sitePaths && /^\/(?!\/)[^\s"<>]*$/.test(link)));
}

/** An https address (or, with `sitePaths`, a path on the Site); null when empty. */
export function optionalLink(text: string, error: WorkspaceErrorCode, field: string, options: { sitePaths?: boolean } = {}) {
  const link = text.trim();
  if (!link) return null;
  if (!isLink(link, options)) throw new WorkspaceError(error, field);
  return link;
}

/** A description of up to MAX_DESCRIPTION characters, trimmed. */
export function descriptionFromInput(raw: string) {
  const description = raw.trim();
  if (description.length > MAX_DESCRIPTION) throw new WorkspaceError("description-too-long", "description");
  return description;
}
