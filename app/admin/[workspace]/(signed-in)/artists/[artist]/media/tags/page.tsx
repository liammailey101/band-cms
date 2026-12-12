import type { Metadata } from "next";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SelectField } from "@/admin/components/select-field";
import { accessToArtist, roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal, WorkspaceError, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { artistForMedia } from "@/media/media";
import { listTags } from "@/media/media-tags";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; tag?: string; done?: string }>;
};

export const metadata: Metadata = { title: "Media tags" };

const DONE: Record<string, string> = { rename: "Tag renamed.", merge: "Tags merged. Every item moved to the tag kept.", delete: "Tag deleted." };

/** Every tag of the Artist's media with how many items have it: rename, merge into another, or delete when unused. For owners, Designers and Editors. */
export default async function MediaTagsScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await artistForMedia(db, staff, artistId).catch(notFoundOnRefusal);
  if (!roleAllows(await accessToArtist(db, staff, artistId), "manage-tags")) notFoundOnRefusal(new WorkspaceError("not-permitted"));
  const tags = await listTags(db, staff, artistId);
  const library = adminPath(slug, `/artists/${artistId}/media`);
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title={`${artist.name}: Media tags`} back={{ href: library, label: "Media library" }}>
        Tags are the words {artist.name}&apos;s media is found by. Renaming or merging a tag changes every item that has it.
      </PageHeader>
      {query.done && Object.hasOwn(DONE, query.done) ? <Notice className="mb-6">{DONE[query.done]}</Notice> : null}
      <p className="mb-6">
        <Link href={`${library}/tags/suggestions`} className="underline underline-offset-4">
          Suggested tags for untagged photos and videos
        </Link>
      </p>
      {tags.length === 0 ? (
        <p className="text-muted-foreground">No tags yet. Tags are added while uploading or editing media.</p>
      ) : (
        <Table>
          <TableCaption className="sr-only">Media tags, most used first</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Tag</TableHead>
              <TableHead scope="col">Items</TableHead>
              <TableHead scope="col">Change</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tags.map((tag) => {
              const refused = query.tag === tag.id ? error : null;
              const action = `${library}/tags/${tag.id}`;
              return (
                <TableRow key={tag.id} id={`tag-${tag.id}`}>
                  <TableCell className="font-medium">{tag.name}</TableCell>
                  <TableCell className="tabular-nums">
                    <Link href={`${library}?tag=${encodeURIComponent(tag.name)}`} className="underline underline-offset-4">
                      {`${tag.count.toLocaleString("en-GB")} ${tag.count === 1 ? "item" : "items"}`}
                      <span className="sr-only">{` tagged ${tag.name}`}</span>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <details open={!!refused} className="grid gap-3">
                      <summary className="cursor-pointer underline underline-offset-4">
                        Rename, merge or delete<span className="sr-only">{` ${tag.name}`}</span>
                      </summary>
                      <div className="mt-3 grid gap-4">
                        <form method="post" action={action} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="action" value="rename" />
                          <Field
                            id={`tag-${tag.id}-name`}
                            label="New name"
                            name="name"
                            required
                            maxLength={50}
                            defaultValue={tag.name}
                            error={refused && query.field === "name" ? refused : null}
                          />
                          <Button type="submit" variant="secondary" size="sm">
                            Rename
                          </Button>
                        </form>
                        {tags.length > 1 ? (
                          <form method="post" action={action} className="flex flex-wrap items-end gap-2">
                            <input type="hidden" name="action" value="merge" />
                            <SelectField
                              id={`tag-${tag.id}-into`}
                              name="into"
                              label="Merge into"
                              options={tags.filter((other) => other.id !== tag.id).map((other) => ({ value: other.id, label: other.name }))}
                              error={refused && query.field === "into" ? refused : null}
                            />
                            <Button type="submit" variant="secondary" size="sm">
                              Merge
                            </Button>
                          </form>
                        ) : null}
                        {tag.count === 0 ? (
                          <form method="post" action={action}>
                            <input type="hidden" name="action" value="delete" />
                            <Button type="submit" variant="destructive-outline" size="sm">
                              Delete<span className="sr-only">{` ${tag.name}`}</span>
                            </Button>
                          </form>
                        ) : null}
                        {refused && query.field !== "name" && query.field !== "into" ? <p className="text-sm font-medium text-destructive">{refused}</p> : null}
                      </div>
                    </details>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </>
  );
}
