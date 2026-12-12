import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { MAX_BULK_ITEMS } from "@/admin/bulk-limits";
import { adminPath, requireStaff } from "@/admin/request-context";
import { SUGGESTION_FIELDS as F } from "@/admin/tag-suggestion-form";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { artistForMedia, mediaThumbnail } from "@/media/media";
import { groupByFirstTag, listTagSuggestions, MAX_SUGGESTED_ALT } from "@/media/tag-suggestions";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; detail?: string; applied?: string }>;
};

export const metadata: Metadata = { title: "Suggested tags" };

/**
 * Tags suggested for untagged photos and videos (from where each is used, and from Claude looking at
 * each photo), grouped by their first tag. Nothing is saved until Apply; up to 100 items at a time.
 */
export default async function TagSuggestionsScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await artistForMedia(db, staff, artistId).catch(notFoundOnRefusal);
  const all = await listTagSuggestions(db, staff, artistId).catch(notFoundOnRefusal);
  const shown = all.slice(0, MAX_BULK_ITEMS);
  const groups = groupByFirstTag(shown);
  const library = adminPath(slug, `/artists/${artistId}/media`);
  const error = workspaceErrorMessage(query.error);
  const refusedItem = error ? query.detail : undefined;
  const applied = Number(query.applied) || 0;

  return (
    <>
      <PageHeader title={`${artist.name}: Suggested tags`} back={{ href: `${library}/tags`, label: "Media tags" }}>
        Tags suggested for photos and videos that have none, from where each is used and from looking at each photo. Nothing is saved until you apply it. Untick
        anything that&apos;s wrong, change its tags, or add tags to a whole group.
      </PageHeader>
      {applied ? <Notice className="mb-6">{`Tags applied to ${applied} ${applied === 1 ? "item" : "items"}.`}</Notice> : null}
      <FormError message={error} className="mb-6" />
      {shown.length === 0 ? (
        <p className="text-muted-foreground">No suggestions waiting. Every photo and video with a suggestion has been tagged.</p>
      ) : (
        <form method="post" action={`${library}/tags/suggestions/apply`} className="grid gap-8">
          <p className="text-sm text-muted-foreground">
            {all.length > shown.length ? `Showing ${shown.length} of ${all.length} waiting. Apply these to see the next lot.` : `${shown.length} waiting.`}
          </p>
          {groups.map(([group, items], index) => (
            <section key={group} aria-labelledby={`group-${index}`} className="grid gap-4">
              <h2 id={`group-${index}`} className="text-lg font-semibold">
                {`${group} (${items.length})`}
              </h2>
              <label className="flex items-center gap-2">
                <input type="checkbox" name={F.skip(group)} className="size-5 accent-primary" />
                {`Leave out the whole “${group}” group this time`}
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  id={`group-${index}-add`}
                  name={F.add(group)}
                  label={`Tags to add to every ticked item in “${group}”`}
                  hint="Comma separated, such as live, 1979."
                  autoComplete="off"
                />
                <Field
                  id={`group-${index}-remove`}
                  name={F.remove(group)}
                  label={`Tags to take off every ticked item in “${group}”`}
                  hint="Comma separated."
                  autoComplete="off"
                />
              </div>
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {items.map(({ item, tags, altText }) => {
                  const thumb = mediaThumbnail(library, item);
                  const refused = refusedItem === item.id ? error : null;
                  return (
                    <li key={item.id} id={`suggestion-${item.id}`} className="grid content-start gap-3 rounded-lg border bg-card p-3">
                      <input type="hidden" name={F.group(item.id)} value={group} />
                      <div className="aspect-[4/3] overflow-hidden rounded-md border bg-muted">
                        {thumb ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumb} alt="" className="size-full object-cover" />
                        ) : (
                          <p className="grid size-full place-items-center text-sm text-muted-foreground">{item.kind === "video" ? "Video" : item.filename}</p>
                        )}
                      </div>
                      <label className="flex items-center gap-2 font-medium break-all">
                        <input type="checkbox" name={F.ids} value={item.id} defaultChecked className="size-5 accent-primary" />
                        {`Apply to ${item.title}`}
                      </label>
                      <Field
                        id={`tags-${item.id}`}
                        name={F.tags(item.id)}
                        label={`Tags for ${item.title}`}
                        defaultValue={tags.join(", ")}
                        error={refused}
                        autoComplete="off"
                        autoFocus={!!refused}
                      />
                      {altText ? (
                        <Field
                          id={`alt-${item.id}`}
                          name={F.alt(item.id)}
                          label={`Alt text for ${item.title}`}
                          hint="Suggested; change it if it's wrong, or clear it to write your own later."
                          defaultValue={altText}
                          maxLength={MAX_SUGGESTED_ALT}
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <div className="border-t pt-4">
            <Button type="submit">Apply tags to the ticked items</Button>
          </div>
        </form>
      )}
    </>
  );
}
