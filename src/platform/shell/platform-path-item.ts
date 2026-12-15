import { eq } from "drizzle-orm";
import { isUuid } from "../../admin/uuid";
import type { Db } from "../../db/client";
import { workspaces } from "../../db/schema";

/** What the breadcrumb ends with below its sidebar item, such as a Workspace's name on its detail page. */
export async function platformPathItem(db: Db, path: string) {
  const workspaceId = /^\/workspaces\/([^/?#]+)/.exec(path)?.[1];
  if (!workspaceId || !isUuid(workspaceId)) return null;
  const [found] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return found ? { label: found.name, href: `/workspaces/${workspaceId}` } : null;
}
