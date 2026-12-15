import { Badge } from "../admin/ui/badge";
import type { HelpStatus } from "../db/schema";
import { HELP_STATUS_NAMES } from "./help-inbox";

const VARIANTS = { new: "warning", waiting: "outline", closed: "muted" } as const;

/** A help request's status: New, Waiting on customer or Closed (#276). In both admins. */
export function HelpStatusBadge({ status }: { status: HelpStatus }) {
  return <Badge variant={VARIANTS[status]}>{HELP_STATUS_NAMES[status]}</Badge>;
}
