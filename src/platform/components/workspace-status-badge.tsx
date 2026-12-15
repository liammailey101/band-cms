import { Badge } from "../../admin/ui/badge";
import { formatPounds } from "../../billing/pricing";
import { WORKSPACE_STATUS_NAMES, type WorkspaceStatus } from "../workspaces";

const VARIANTS = { active: "success", suspended: "warning", closed: "muted" } as const;

/** A Workspace's status: Active, Suspended or Closed. */
export function WorkspaceStatusBadge({ status }: { status: WorkspaceStatus }) {
  return <Badge variant={VARIANTS[status]}>{WORKSPACE_STATUS_NAMES[status]}</Badge>;
}

/** A Workspace's monthly bill as the Platform admin shows it. */
export function billText(bill: number | "custom" | "none") {
  return bill === "custom" ? "Custom price" : bill === "none" ? "Not billed (Closed)" : formatPounds(bill);
}
