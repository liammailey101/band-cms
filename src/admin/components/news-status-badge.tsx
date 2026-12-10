import type { NewsStatus } from "@/content/news";
import { Badge } from "../ui/badge";

const LABELS: Record<NewsStatus, string> = {
  draft: "Never published",
  scheduled: "Scheduled",
  published: "Published",
  changed: "Unpublished changes",
};

export function NewsStatusBadge({ status }: { status: NewsStatus }) {
  return <Badge variant={status === "published" ? "secondary" : "outline"}>{LABELS[status]}</Badge>;
}
