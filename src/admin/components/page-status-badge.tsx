import type { PageStatus } from "@/page-builder/page-builder";
import { Badge } from "../ui/badge";

const LABELS: Record<PageStatus, string> = {
  published: "Published",
  changed: "Unpublished changes",
  unpublished: "Never published",
};

export function PageStatusBadge({ status }: { status: PageStatus }) {
  return <Badge variant={status === "published" ? "secondary" : "outline"}>{LABELS[status]}</Badge>;
}
