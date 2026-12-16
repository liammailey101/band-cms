import Link from "next/link";
import type { ReactNode } from "react";
import { CONTENT_TYPES } from "@/admin/content-types";
import type { ContentType } from "@/db/schema";
import { Button } from "@/admin/ui/button";
import { EmptyList } from "./empty-list";

/**
 * A Content list with nothing in it yet: what the items are for, then "Add your first …" and a
 * Content import ("Import from a spreadsheet"), and any of the list's own ways in (such as Connect Bandsintown).
 */
export function ContentEmptyList({ type, artistName, addHref, importHref, more, children }: { type: ContentType; artistName: string; addHref: string; importHref: string; more?: ReactNode; children?: ReactNode }) {
  const names = CONTENT_TYPES[type];
  return (
    <EmptyList
      title={`No ${names.items} yet`}
      actions={
        <>
          <Button asChild>
            <Link href={addHref}>{`Add your first ${names.item}`}</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`${importHref}?type=${type}`}>Import from a spreadsheet</Link>
          </Button>
          {more}
        </>
      }
    >
      {children ?? `${names.items} you add show on every one of ${artistName}'s Sites that lists them.`}
    </EmptyList>
  );
}
