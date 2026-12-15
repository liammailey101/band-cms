import Link from "next/link";
import { adminPath } from "../paths";
import { Alert, AlertDescription } from "../ui/alert";

/** Over every owner screen while an invited Workspace has billed Sites and no payment details (#270). */
export function PaymentDueNotice({ slug, daysLeft }: { slug: string; daysLeft: number }) {
  return (
    <Alert role="status" className="mb-6 border-warning bg-warning-surface">
      <AlertDescription>
        {daysLeft > 0 ? `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left to add payment details. ` : "Payment details are due now. "}
        <Link href={adminPath(slug, "/billing")} className="font-medium underline underline-offset-4">
          Add them on Billing
        </Link>
      </AlertDescription>
    </Alert>
  );
}
