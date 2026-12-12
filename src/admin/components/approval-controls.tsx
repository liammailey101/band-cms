import { formatSiteDateTime } from "../../content/dates";
import type { ItemApproval } from "../../content/approvals";
import { roleAllows, type ArtistAccess } from "../permissions";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { SaveBar } from "./save-bar";

/** The status messages every Content item screen shows after an action, by its `?<key>=1`. */
export const ITEM_NOTICES = {
  saved: "Draft saved. Visitors see it only after it is published.",
  published: "Published.",
  submitted: "Submitted for Approval. It goes live once Staff approve it.",
  unpublished: "Unpublished. It is no longer on any Site; it is kept as a Draft.",
  discarded: "Unpublished changes discarded.",
} as const;

/** Which notice the query asks for, if any. */
export function itemNotice(query: Partial<Record<string, string>>): string | null {
  const key = (Object.keys(ITEM_NOTICES) as (keyof typeof ITEM_NOTICES)[]).find((k) => query[k]);
  return key ? ITEM_NOTICES[key] : null;
}

/**
 * The form's go-live button: "Save and publish" for those who may publish,
 * "Save and submit for approval" for an Artist contributor whose Drafts
 * need Approval.
 */
export function PublishButton({ base, access }: { base: string; access: ArtistAccess }) {
  return roleAllows(access, "publish-content") ? (
    <Button type="submit" formAction={`${base}/publish`}>
      Save and publish
    </Button>
  ) : (
    <Button type="submit" formAction={`${base}/submit`}>
      Save and submit for approval
    </Button>
  );
}

/** A Content item form's save bar: Save draft and publish (or submit), with its changes saved to the Draft as typing stops. */
export function ContentSaveBar({ base, access }: { base: string; access: ArtistAccess }) {
  return (
    <SaveBar autosave={`${base}/save`}>
      <Button type="submit" variant="secondary">
        Save draft
      </Button>
      <PublishButton base={base} access={access} />
    </SaveBar>
  );
}

/** Where the item stands with Approval: waiting, or sent back with Staff's note. Nothing when neither. */
export function ApprovalNotice({ approval, className }: { approval: ItemApproval | null; className?: string }) {
  if (!approval) return null;
  if (approval.status === "pending") {
    return (
      <Alert className={className}>
        <AlertTitle>Waiting for Approval</AlertTitle>
        <AlertDescription>{`Submitted ${formatSiteDateTime(approval.submittedAt)} (UK time). Staff will approve it or send it back.`}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="destructive" className={className}>
      <AlertTitle>Sent back by Staff</AlertTitle>
      <AlertDescription>
        <p className="whitespace-pre-line">{approval.note}</p>
        <p>Make the changes, then submit it again.</p>
      </AlertDescription>
    </Alert>
  );
}
