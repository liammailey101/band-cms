import { handleStaffForm } from "@/admin/request-context";
import { BRIEF_IMAGES_MAX } from "@/ai/design-brief-images";
import { configuredDesignModel, startDesignSession } from "@/ai/design-sessions";
import { REFERENCE_SITES_MAX } from "@/ai/reference-sites";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** A first design can take the model a few minutes. */
export const maxDuration = 300;

/** Start a Design session from the Designer's brief and show what came back. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design`;
  return handleStaffForm(request, workspace, `${screen}#brief`, async (signedIn, form) => {
    const brief = String(form.get("brief") ?? "");
    const images = Array.from({ length: BRIEF_IMAGES_MAX + 1 }, (_, i) => i + 1).flatMap((n) => {
      const file = form.get(`image${n}`);
      return typeof file === "string" || file === null ? [] : [{ file, note: String(form.get(`note${n}`) ?? ""), useOnSite: form.get(`use${n}`) === "yes" }];
    });
    const references = Array.from({ length: REFERENCE_SITES_MAX + 1 }, (_, i) => i + 1).map((n) => ({
      url: String(form.get(`site${n}`) ?? ""),
      note: String(form.get(`sitenote${n}`) ?? ""),
      screenshots: form.getAll(`siteshots${n}`).filter((value) => typeof value !== "string"),
    }));
    const sessionId = await startDesignSession(getDb(), signedIn.staff, site, { brief, images, references }, configuredDesignModel());
    return `${screen}?session=${sessionId}#design-${sessionId}`;
  });
}
