import type { ItemApproval } from "../../content/approvals";
import type { ArtistAccess } from "../permissions";
import { Button } from "../ui/button";
import { PublishButton } from "./approval-controls";
import { SaveBar } from "./save-bar";

/**
 * A Content item form's save bar: Save draft, Preview and publish (or submit), with changes saved to the
 * Draft as typing stops. Preview saves the Draft too and opens it, as its Site would show it, in a new
 * tab. Not while the item waits for Approval: saving the Draft withdraws it, so only Save draft does
 * (Preview then shows the Draft as it was sent for Approval).
 */
export function ContentSaveBar({ base, access, approval, className }: { base: string; access: ArtistAccess; approval: ItemApproval | null; className?: string }) {
  const waiting = approval?.status === "pending";
  return (
    <SaveBar
      autosave={waiting ? undefined : `${base}/save`}
      note={waiting ? "Changes aren't saved by themselves while this waits for Approval: Save draft withdraws it." : undefined}
      className={className}
    >
      <Button type="submit" variant="secondary">
        Save draft
      </Button>
      <Button type="submit" variant="outline" formAction={`${base}/preview`} formTarget="_blank">
        Preview<span className="sr-only"> (opens in a new tab)</span>
      </Button>
      <PublishButton base={base} access={access} />
    </SaveBar>
  );
}
