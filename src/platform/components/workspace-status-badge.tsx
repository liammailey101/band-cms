import { Badge } from "../../admin/ui/badge";
import { WORKSPACE_STATUS_NAMES, type WorkspaceStatus } from "../workspaces";

const VARIANTS = { active: "success", suspended: "warning", closed: "muted" } as const;

/** A Workspace's status: Active, Suspended or Closed. */
export function WorkspaceStatusBadge({ status }: { status: WorkspaceStatus }) {
  return <Badge variant={VARIANTS[status]}>{WORKSPACE_STATUS_NAMES[status]}</Badge>;
}
