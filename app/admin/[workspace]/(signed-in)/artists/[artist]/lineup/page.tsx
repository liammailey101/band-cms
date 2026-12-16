import type { Metadata } from "next";
import Link from "next/link";
import { FormError } from "@/admin/components/form-error";
import { LineupOrderEditor } from "@/admin/components/lineup-order-editor";
import { Notice } from "@/admin/components/notice";
import { EmptyList } from "@/admin/components/empty-list";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { lineupNeedingAttention, listLineup } from "@/content/lineup";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; reordered?: string; deleted?: string }>;
};

export const metadata: Metadata = { title: "Line-up" };

/** The Artist's Line-up members, in order: drag or move them, then save the order. Editors of the Artist and owners. */
export default async function LineupScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const members = await listLineup(db, staff, artist.id);
  const base = adminPath(slug, `/artists/${artist.id}/lineup`);
  const attention = await lineupNeedingAttention(db, artist.id, members);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Line-up`}
        back={{ href: adminPath(slug), label: "Artists" }}
        actions={
          <Button asChild>
            <Link href={`${base}/new`}>Add a Line-up member</Link>
          </Button>
        }
      >
        Line-up members show on every one of {artist.name}&apos;s Sites in this order, as soon as you save.
      </PageHeader>
      {query.reordered ? <Notice className="mb-6">Order saved.</Notice> : null}
      {query.deleted ? <Notice className="mb-6">Line-up member deleted.</Notice> : null}
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      {members.length === 0 ? (
        <EmptyList
          title="No Line-up members yet"
          actions={
            <Button asChild>
              <Link href={`${base}/new`}>Add your first Line-up member</Link>
            </Button>
          }
        >
          Each member shows with their role and photo on every one of {artist.name}&apos;s Sites with a Line-up.
        </EmptyList>
      ) : (
        <form method="post" action={`${base}/reorder`} className="grid max-w-3xl gap-4">
          <p className="text-sm text-muted-foreground">Drag a Line-up member by its handle, or use Move up and Move down, then save the order.</p>
          <LineupOrderEditor members={members.map((m) => ({ id: m.id, name: m.name, role: m.role, current: m.current, href: `${base}/${m.id}`, needsAttention: attention.has(m.id) }))} />
          <Button type="submit" variant="secondary" className="justify-self-start">
            Save order
          </Button>
        </form>
      )}
    </>
  );
}
