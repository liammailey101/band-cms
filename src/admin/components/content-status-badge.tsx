import type { NewsStatus } from "@/content/news";
import { Badge } from "../ui/badge";

const LABELS: Record<NewsStatus, string> = {
  draft: "Never published",
  scheduled: "Scheduled",
  published: "Published",
  changed: "Unpublished changes",
};

/** Where a Content item (News post, Gig) stands: never published, scheduled, live, or live with unpublished changes. */
export function ContentStatusBadge({ status }: { status: NewsStatus }) {
  return <Badge variant={status === "published" ? "secondary" : "outline"}>{LABELS[status]}</Badge>;
}
