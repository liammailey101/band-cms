import type { ItemApproval } from "../../content/approvals";
import type { ArtistAccess } from "../permissions";
import { Button } from "../ui/button";
import { PublishButton } from "./approval-controls";
import { SaveBar } from "./save-bar";

/**
 * A Content item form's save bar: Save draft and publish (or submit), with changes saved to the Draft as
 * typing stops. Not while the item waits for Approval: saving the Draft withdraws it, so only Save draft does.
 */
export function ContentSaveBar({ base, access, approval }: { base: string; access: ArtistAccess; approval: ItemApproval | null }) {
  const waiting = approval?.status === "pending";
  return (
    <SaveBar autosave={waiting ? undefined : `${base}/save`} note={waiting ? "Changes aren't saved by themselves while this waits for Approval: Save draft withdraws it." : undefined}>
      <Button type="submit" variant="secondary">
        Save draft
      </Button>
      <PublishButton base={base} access={access} />
    </SaveBar>
  );
}
