import { getDb } from "@/db/client";
import { mediaStorage } from "@/media/storage";
import { platformDomain } from "@/routing/platform-domain";
import { isPreviewHost } from "@/routing/route-request";
import { wizardPhotoKey } from "@/wizard/site-wizards";
import { wizardPreviewPhoto } from "@/wizard/wizard-preview";

type Context = { params: Promise<{ token: string; photo: string }> };

/** A New Site wizard's photo, as its direction previews show it (#295): only on the preview host, and only with the preview's own link. */
export async function GET(request: Request, { params }: Context) {
  const { token, photo } = await params;
  const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!isPreviewHost(request.headers.get("host") ?? "", platformDomain())) return notFound();
  const found = await wizardPreviewPhoto(getDb(), token, photo, new Date());
  const bytes = found && (await mediaStorage().get(wizardPhotoKey(found.wizardId, found.id)));
  if (!found || !bytes) return notFound();
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": found.contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
