import { handleStaffForm } from "@/admin/request-context";
import { configuredDesignModel } from "@/ai/design-sessions";
import { takeDesignStep } from "@/ai/design-steps";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string; session: string }> };

/** A step can take the model a few minutes. */
export const maxDuration = 300;

/** Refine the built Site by one step, from the Designer's suggestion and any pictures. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design/${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, `${screen}#suggestion`, async (signedIn, form) => {
    const pictures = await Promise.all(
      form
        .getAll("pictures")
        .filter((value): value is File => typeof value !== "string")
        .map(async (file) => ({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) })),
    );
    const step = await takeDesignStep(getDb(), signedIn.staff, site, session, { suggestion: String(form.get("suggestion") ?? ""), pictures }, configuredDesignModel());
    return `${screen}?${step.ok ? "step" : "step-failed"}=${step.number}#step-${step.number}`;
  });
}
