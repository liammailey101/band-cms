import { handleStaffForm } from "@/admin/request-context";
import { answerReferenceSite, configuredDesignModel } from "@/ai/design-sessions";
import { getDb } from "@/db/client";

type Context = {
  params: Promise<{ workspace: string; site: string; session: string }>;
};

/** Answering the last waiting reference site sends the brief, which can take the model a few minutes. */
export const maxDuration = 300;

/** Screenshots for a reference site Band CMS couldn't open, or carry on without it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design?session=${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, `${screen}#design-${encodeURIComponent(session)}`, async (signedIn, form) => {
    const number = Number(form.get("number"));
    const answer = form.get("answer") === "leave-out" ? "leave-out" : { screenshots: form.getAll("screenshots").filter((value) => typeof value !== "string") };
    await answerReferenceSite(getDb(), signedIn.staff, site, session, Number.isInteger(number) ? number : 0, answer, configuredDesignModel());
    return `${screen}#design-${encodeURIComponent(session)}`;
  });
}
