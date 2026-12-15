import Link from "next/link";
import { adminPath } from "../paths";

/**
 * Over every admin screen while a Workspace is Suspended (everyone), or while
 * a payment is failing and Stripe retries (owners) (#273). Only owners can pay,
 * so only they get the Billing link.
 */
export function StandingNotice({ slug, suspendedFor, paymentFailing, isOwner }: { slug: string; suspendedFor: "payment" | "by-hand" | null; paymentFailing: boolean; isOwner: boolean }) {
  const billing = (
    <Link href={adminPath(slug, "/billing")} className="font-medium underline underline-offset-4">
      Go to Billing
    </Link>
  );
  if (suspendedFor) {
    const why =
      suspendedFor === "payment"
        ? isOwner
          ? "This Workspace is suspended because payment hasn't been made, so its Sites are unavailable and changes can't be saved. Paying makes everything available again at once; nothing has been deleted. "
          : "This Workspace is suspended, so its Sites are unavailable and changes can't be saved. Nothing has been deleted. A Workspace owner can lift it on Billing."
        : "Band CMS has suspended this Workspace, so its Sites are unavailable and changes can't be saved. Nothing has been deleted. Use Get help to ask why.";
    return (
      <div role="status" className="mb-6 rounded-lg border border-l-4 border-destructive bg-card px-4 py-3">
        <p>
          {why}
          {suspendedFor === "payment" && isOwner ? billing : null}
        </p>
      </div>
    );
  }
  if (!paymentFailing || !isOwner) return null;
  return (
    <div role="status" className="mb-6 rounded-lg border border-warning bg-warning-surface px-4 py-3">
      <p>
        {"Your last payment didn't go through. Stripe will try again over the next two weeks or so; update your payment details before then, or this Workspace's Sites will become unavailable. "}
        {billing}
      </p>
    </div>
  );
}
