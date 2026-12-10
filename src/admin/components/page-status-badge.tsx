import type { PageStatus } from "@/page-builder/page-builder";
import { Badge } from "../ui/badge";

const LABELS: Record<PageStatus, string> = {
  published: "Published",
  changed: "Unpublished changes",
  unpublished: "Never published",
};

const VARIANTS = { published: "success", changed: "warning", unpublished: "muted" } as const satisfies Record<PageStatus, string>;

/** Where a Page stands: live, live with unpublished changes, or never published. */
export function PageStatusBadge({ status }: { status: PageStatus }) {
  return <Badge variant={VARIANTS[status]}>{LABELS[status]}</Badge>;
}
