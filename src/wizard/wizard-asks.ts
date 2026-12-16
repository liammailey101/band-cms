import { and, eq } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { ASK_FILE_MAX_BYTES, asksOfWizard, checkedAnswer, isOpen, recordAnswer, type AskReply } from "../ai/creator-asks";
import type { Db } from "../db/client";
import { creatorAsks, siteWizardPhotos } from "../db/schema";
import { mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { addWizardPhotos, requireWizard } from "./site-wizards";

/**
 * Answer one of a New Site wizard's Creator asks (#300): typed or picked, a
 * photo (which becomes one of the wizard's Site photos, so counts towards
 * its five), or "Skip, you choose". Once none is open, the Designer asks for
 * the directions again and the creator designs with the answers. Returns
 * whether any ask is still open.
 */
export async function answerWizardAsk(db: Db, actor: Actor, wizardId: string, askId: string, reply: AskReply, storage: MediaStorage = mediaStorage()) {
  await requireWizard(db, actor, wizardId);
  const [ask] = isUuid(askId) ? await db.select().from(creatorAsks).where(and(eq(creatorAsks.id, askId), eq(creatorAsks.wizardId, wizardId))) : [];
  if (!ask) throw new WorkspaceError("ask-not-found");
  if (!isOpen(ask)) throw new WorkspaceError("ask-answered");
  if (reply.kind === "skip") await recordAnswer(db, ask.id, { answer: null, skipped: true }, actor.id);
  else if (reply.kind === "answer") await recordAnswer(db, ask.id, { answer: checkedAnswer(reply.answer) }, actor.id);
  else {
    if (reply.file.size === 0) throw new WorkspaceError("ask-file-missing", "file");
    if (reply.file.size > ASK_FILE_MAX_BYTES) throw new WorkspaceError("ask-file-too-big", "file");
    const [photo] = await addWizardPhotos(db, actor, wizardId, [reply.file], storage, { keepAnswersChecked: true }).catch((error: unknown) => {
      // The wizard's own photo errors, said for this form.
      if (error instanceof WorkspaceError && error.code === "wizard-photo-unsupported") throw new WorkspaceError("ask-file-unsupported", "file");
      if (error instanceof WorkspaceError && error.code === "wizard-photos-too-many") throw new WorkspaceError("ask-photos-full", "file");
      throw error;
    });
    const size = photo.width && photo.height ? `, ${photo.width} by ${photo.height} pixels` : "";
    try {
      await recordAnswer(db, ask.id, { answer: `Sent a photo for the Site, "${photo.filename}"${size}: it is one of the Site's photos now. Use it where you asked for it.`, wizardPhotoId: photo.id }, actor.id);
    } catch (error) {
      // Answered meanwhile (another tab): the photo isn't kept.
      await db.delete(siteWizardPhotos).where(eq(siteWizardPhotos.id, photo.id));
      await storage.deleteFolder(`${wizardId}/${photo.id}`);
      throw error;
    }
  }
  log.info("wizard.ask_answered", { wizardId, ask: ask.number, how: reply.kind });
  return { open: (await asksOfWizard(db, wizardId)).some(isOpen) };
}
