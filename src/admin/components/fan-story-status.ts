import type { FanStoryStatus } from "@/db/schema";

/** How each Fan story status reads in the admin, and its badge. */
export const FAN_STORY_STATUS: Record<FanStoryStatus, { label: string; badge: "warning" | "success" | "muted" }> = {
  pending: { label: "Waiting for Approval", badge: "warning" },
  approved: { label: "Approved, showing", badge: "success" },
  declined: { label: "Declined", badge: "muted" },
};
