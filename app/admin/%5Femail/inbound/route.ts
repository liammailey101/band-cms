import { adminOrigin } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { carriesSecret } from "@/jobs/scheduler";
import { log } from "@/observability/log";
import { withRequestLog } from "@/observability/request-log";
import { platformOriginBeside } from "@/platform/workspace-invitations";
import { receiveHelpEmail } from "@/support/help-inbox";

/**
 * Email that arrives for the support address (#276), handed over by the
 * inbound-email service as JSON `{ from, to: [...], subject, text }` with
 * `Authorization: Bearer <INBOUND_EMAIL_SECRET>`. Replies to help requests
 * thread back into them; anything else is acknowledged and dropped. Without
 * INBOUND_EMAIL_SECRET set it answers not found.
 */
export async function POST(request: Request) {
  return withRequestLog("help.inbound", request, {}, async () => {
    if (!process.env.INBOUND_EMAIL_SECRET) return new Response("Not found", { status: 404 });
    if (!carriesSecret(request, process.env.INBOUND_EMAIL_SECRET)) return new Response("Forbidden", { status: 403 });
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const to = Array.isArray(body?.to) ? body.to.filter((t): t is string => typeof t === "string") : typeof body?.to === "string" ? [body.to] : [];
    if (!body || typeof body.from !== "string" || typeof body.text !== "string" || to.length === 0) return Response.json({ error: "from, to and text are needed" }, { status: 400 });
    const result = await receiveHelpEmail(
      getDb(),
      { from: body.from, to, subject: typeof body.subject === "string" ? body.subject : "", text: body.text },
      { mailer: devMailer(), platformOrigin: platformOriginBeside(adminOrigin(request.headers)) },
    );
    log.info("help.inbound_received", { result });
    // Always 200 for a well-formed email: the service shouldn't retry what we chose not to keep.
    return Response.json({ result });
  });
}
