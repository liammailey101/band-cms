import { adminOrigin, handleStaffForm } from "@/admin/request-context";
import { designCheckRun } from "@/ai/design-checks";
import { configuredDesignModel } from "@/ai/design-sessions";
import { takeDesignStep } from "@/ai/design-steps";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string; session: string }> };

/** A step can take the model a few minutes, more with the accessibility check and the creator's fixes (#213). */
export const maxDuration = 800;

/** The part the suggestion is aimed at, if any (#212). */
function aimFrom(form: FormData) {
  const componentId = String(form.get("aim") ?? "");
  return componentId ? { componentId, part: String(form.get("aimPart") ?? "") || undefined } : null;
}

/** Refine the built Site by one step, from the Designer's suggestion and any pictures. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design/${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, `${screen}#suggestion`, async (signedIn, form) => {
    // Read only once their count and sizes pass (src/ai/design-steps.ts).
    const pictures = form
      .getAll("pictures")
      .filter((value): value is File => typeof value !== "string")
      .map((file) => ({ name: file.name, type: file.type, size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) }));
    const step = await takeDesignStep(getDb(), signedIn.staff, site, session, { suggestion: String(form.get("suggestion") ?? ""), pictures, aim: aimFrom(form) }, configuredDesignModel(), {
      check: designCheckRun(adminOrigin(request.headers)),
    });
    // The creator asked the Designer first (#300): the step waits for the answers.
    if (step.asking) return `${screen}?asked=${step.number}#step-${step.number}`;
    return `${screen}?${step.ok ? "step" : "step-failed"}=${step.number}#step-${step.number}`;
  });
}
