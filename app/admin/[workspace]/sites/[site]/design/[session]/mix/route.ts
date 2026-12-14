import { handleStaffForm } from "@/admin/request-context";
import { configuredDesignModel, mixDirections } from "@/ai/design-sessions";
import { getDb } from "@/db/client";

type Context = {
  params: Promise<{ workspace: string; site: string; session: string }>;
};

/** A mix can take the model a few minutes. */
export const maxDuration = 300;

/** Ask the creator for a new Design direction mixing those offered. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design?session=${encodeURIComponent(session)}`;
  return handleStaffForm(
    request,
    workspace,
    `${screen}#mix-${encodeURIComponent(session)}`,
    async (signedIn, form) => {
      const number = await mixDirections(
        getDb(),
        signedIn.staff,
        site,
        session,
        { instruction: String(form.get("instruction") ?? "") },
        configuredDesignModel(),
      );
      return `${screen}&${number === null ? "mix-failed=1" : `mixed=${number}`}#design-${encodeURIComponent(session)}`;
    },
  );
}
