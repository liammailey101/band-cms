import Link from "next/link";
import { adminPath } from "../paths";

/** Over every owner screen while an invited Workspace has billed Sites and no payment details (#270). */
export function PaymentDueNotice({ slug, daysLeft }: { slug: string; daysLeft: number }) {
  return (
    <div className="mb-6 rounded-lg border border-warning bg-warning-surface px-4 py-3">
      <p>
        {daysLeft > 0 ? `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left to add payment details. ` : "Payment details are due now. "}
        <Link href={adminPath(slug, "/billing")} className="font-medium underline underline-offset-4">
          Add them on Billing
        </Link>
      </p>
    </div>
  );
}
