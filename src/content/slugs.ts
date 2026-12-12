import { eq } from "drizzle-orm";
import { MAX_SLUG, SLUG } from "../admin/forms/rules";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists } from "../db/schema";

/**
 * URL names of Content items (a News post's, a Gig's): unique per Artist and
 * Content type, among live items and Drafts alike, so publishing never
 * clashes. Shared by every Content type.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export { MAX_SLUG, SLUG };

/** "New album: 'Dig Yourself Deep'!" → "new-album-dig-yourself-deep"; `fallback` if nothing is left. */
export function slugify(text: string, fallback = "item") {
  const slug = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/, "");
  return slug || fallback;
}

/** A form's checked fields, with the URL name made from the title when it was left empty. */
export function withSlug<T extends { slug: string; title: string }>(fields: T): T {
  return { ...fields, slug: fields.slug || slugify(fields.title) };
}

/** A typed URL name, or one made from `fallbackText` when empty; refused on the `slug` field if unusable. */
export function slugFromInput(typed: string, fallbackText: string) {
  const slug = typed.trim() ? typed.trim().toLowerCase() : slugify(fallbackText);
  if (!SLUG.test(slug) || slug.length > MAX_SLUG) throw new WorkspaceError("slug-invalid", "slug");
  return slug;
}

/** Every URL name the items use, live or in their Drafts. */
export function slugsInUse(rows: { slug: string; draft: { slug: string } | null }[]) {
  return new Set(rows.flatMap((r) => (r.draft ? [r.slug, r.draft.slug] : [r.slug])));
}

/** `wanted`, or `wanted-2`, `wanted-3`... whichever is not in use. */
export function firstFreeSlug(used: Set<string>, wanted: string) {
  if (!used.has(wanted)) return wanted;
  for (let n = 2; ; n++) {
    const candidate = `${wanted.slice(0, MAX_SLUG - String(n).length - 1)}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** URL name changes for one Artist happen one at a time, so two Drafts can't claim the same one at once. */
export async function lockArtistForSlugs(tx: Tx, artistId: string) {
  await tx.select({ id: artists.id }).from(artists).where(eq(artists.id, artistId)).for("update");
}
