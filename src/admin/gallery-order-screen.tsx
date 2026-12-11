import { FormError } from "./components/form-error";
import { GalleryOrderList } from "./components/gallery-order-list";
import { Notice } from "./components/notice";
import { PageHeader } from "./components/page-header";
import { CONTENT_TYPES } from "./content-types";
import { adminPath, handleStaffForm, requireStaff } from "./request-context";
import { Button } from "./ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "./workspace-error";
import { contentArtist } from "@/content/content-artist";
import { formatSiteDay } from "@/content/dates";
import { galleriesInOrder, setGalleryOrder, type GalleryKind } from "@/content/gallery-order";
import { getDb } from "@/db/client";

type ScreenProps = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
};

/**
 * The screen where Editors set the hand-set order of an Artist's Photo or
 * Video galleries (src/content/gallery-order.ts), which gallery lists set to
 * "Hand-set order" show.
 */
export async function GalleryOrderScreen({ kind, params, searchParams }: ScreenProps & { kind: GalleryKind }) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await contentArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const galleries = await galleriesInOrder(db, staff, artist.id, kind).catch(notFoundOnRefusal);
  const names = CONTENT_TYPES[kind];
  const list = adminPath(slug, `/artists/${artist.id}/${names.section}`);

  return (
    <>
      <PageHeader title={`${artist.name}: order of ${names.items}`} back={{ href: list, label: `${artist.name}: ${names.items}` }}>
        Gallery lists set to Hand-set order show {names.items} in this order on every one of {artist.name}&apos;s Sites, as soon as you save. Galleries
        added later come after these, newest first.
      </PageHeader>
      {query.saved ? <Notice className="mb-6">Order saved.</Notice> : null}
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      {galleries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{`No ${names.items} yet.`}</p>
      ) : (
        <form method="post" action={`${list}/order/save`} className="grid max-w-3xl gap-4">
          <p className="text-sm text-muted-foreground">Drag a gallery by its handle, or use Move up and Move down.</p>
          <GalleryOrderList
            galleries={galleries.map((g) => ({ id: g.id, title: g.title, dateLabel: formatSiteDay(g.date, "short"), published: g.published }))}
          />
          <Button type="submit" className="justify-self-start">
            Save order
          </Button>
        </form>
      )}
    </>
  );
}

type RouteContext = { params: Promise<{ workspace: string; artist: string }> };

/** The POST handler saving that screen's order. */
export function galleryOrderAction(kind: GalleryKind) {
  return async function POST(request: Request, { params }: RouteContext) {
    const { workspace, artist } = await params;
    const screen = `/artists/${encodeURIComponent(artist)}/${CONTENT_TYPES[kind].section}/order`;
    return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
      const ids = form.getAll("gallery").map((value) => (typeof value === "string" ? value : ""));
      await setGalleryOrder(getDb(), signedIn.staff, artist, kind, ids);
      return `${screen}?saved=1`;
    });
  };
}
