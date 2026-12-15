import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { PageRequest } from "@/db/paging";
import { staff } from "@/db/schema";
import { WorkspaceError } from "./workspace-error";

/** The page sizes on offer: tables of rows, and grids of pictures. */
export const PAGE_SIZE_CHOICES = { table: [10, 25, 50, 100], grid: [24, 48, 96] } as const;
const DEFAULT_PAGE_SIZE = { table: 25, grid: 48 } as const;

/** Every admin list that pages, and whether it is a table or a grid of pictures. Its name keys the Staff member's chosen size. */
export const ADMIN_LISTS = {
  artists: "table",
  staff: "table",
  pages: "table",
  approvals: "table",
  "approval-stories": "table",
  "saved-themes": "table",
  news: "table",
  gigs: "table",
  releases: "table",
  "photo-galleries": "table",
  "video-galleries": "table",
  songs: "table",
  press: "table",
  media: "grid",
  fans: "table",
  "fan-data-requests": "table",
  "fan-stories": "table",
  "presale-codes": "table",
  enquiries: "table",
  imports: "table",
  "band-cms-changes": "table",
  "platform-help": "table",
  "platform-log": "table",
  "platform-workspaces": "table",
} as const satisfies Record<string, keyof typeof PAGE_SIZE_CHOICES>;

export type AdminList = keyof typeof ADMIN_LISTS;

/** The sizes `list` offers, and the one it starts at. */
export function pageSizesOf(list: AdminList) {
  const kind = ADMIN_LISTS[list];
  return { choices: PAGE_SIZE_CHOICES[kind] as readonly number[], fallback: DEFAULT_PAGE_SIZE[kind] };
}

/** Whether `name` is one of the admin lists (it comes from a form, so it is checked). */
export function isAdminList(name: string): name is AdminList {
  return Object.hasOwn(ADMIN_LISTS, name);
}

/** The page of `list` to show this Staff member: the page from the address, at the size they last chose for that list. */
export async function pageRequestFor(db: Db, staffId: string, list: AdminList, query: { page?: string }): Promise<PageRequest> {
  const [row] = await db.select({ sizes: staff.listPageSizes }).from(staff).where(eq(staff.id, staffId));
  const { choices, fallback } = pageSizesOf(list);
  const chosen = row?.sizes[list];
  return { page: Number(query.page) || 1, size: chosen !== undefined && choices.includes(chosen) ? chosen : fallback };
}

/** Remember the page size this Staff member chose for `list`, for every browser they use. */
export async function saveListPageSize(db: Db, staffId: string, list: AdminList, size: number) {
  if (!pageSizesOf(list).choices.includes(size)) throw new WorkspaceError("page-size-invalid", "size");
  await db
    .update(staff)
    .set({ listPageSizes: sql`${staff.listPageSizes} || ${JSON.stringify({ [list]: size })}::jsonb` })
    .where(eq(staff.id, staffId));
}

/** Lists that can be seen as a grid of pictures or a list with details; the first is how they start. */
export const LIST_VIEWS = { media: ["grid", "list"] } as const satisfies Partial<Record<AdminList, readonly ["grid", "list"]>>;
/** How a list with views is shown. */
export type ListView = "grid" | "list";

/** Whether `name` is a list with views (it comes from a form, so it is checked). */
export function hasListViews(name: string): name is keyof typeof LIST_VIEWS {
  return Object.hasOwn(LIST_VIEWS, name);
}

/** How this Staff member last chose to see `list`. */
export async function listViewFor(db: Db, staffId: string, list: keyof typeof LIST_VIEWS): Promise<ListView> {
  const [row] = await db.select({ views: staff.listViews }).from(staff).where(eq(staff.id, staffId));
  const chosen = row?.views[list];
  return chosen && (LIST_VIEWS[list] as readonly string[]).includes(chosen) ? chosen : LIST_VIEWS[list][0];
}

/** Remember how this Staff member chose to see `list`, for every browser they use. */
export async function saveListView(db: Db, staffId: string, list: keyof typeof LIST_VIEWS, view: string) {
  if (!(LIST_VIEWS[list] as readonly string[]).includes(view)) throw new WorkspaceError("list-view-invalid", "view");
  await db
    .update(staff)
    .set({ listViews: sql`${staff.listViews} || ${JSON.stringify({ [list]: view })}::jsonb` })
    .where(eq(staff.id, staffId));
}
