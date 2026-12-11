import { CONTENT_TYPES } from "./content-types";
import { handleStaffForm } from "./request-context";
import { setGalleryOrder, type GalleryKind } from "@/content/gallery-order";
import { getDb } from "@/db/client";

type RouteContext = { params: Promise<{ workspace: string; artist: string }> };

/** The POST handler saving the gallery order screen (src/admin/gallery-order-screen.tsx). */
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
