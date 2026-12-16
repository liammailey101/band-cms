import { WorkspaceError } from "../admin/workspace-error";
import type { DesignModelAnswer } from "../ai/design-model";
import type { Db } from "../db/client";
import { devMailer } from "../email/dev-mailer";
import { aiPausedForWorkspace, recordWorkspaceAiCall } from "../platform/ai-spend";

/**
 * Ask the model for a New Site wizard: refused while Band CMS has paused the
 * AI site creator for the Workspace or for everyone, and kept for AI spend
 * under the Workspace (#277), as the wizard has no Site yet.
 */
export async function askForWizard<T>(db: Db, workspaceId: string, call: () => Promise<DesignModelAnswer<T>>) {
  if (await aiPausedForWorkspace(db, workspaceId)) throw new WorkspaceError("ai-paused");
  const answer = await call();
  if (answer.usage) await recordWorkspaceAiCall(db, workspaceId, answer.usage, { mailer: devMailer() });
  return answer;
}
