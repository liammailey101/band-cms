import Link from "next/link";
import type { ReactNode } from "react";
import type { ItemApproval } from "@/content/approvals";
import type { NewsStatus } from "@/content/news";
import type { ArtistAccess } from "../permissions";
import { roleAllows } from "../permissions";
import { Button } from "../ui/button";
import { ContentSaveBar } from "./content-save-bar";
import { ContentStatusBadge } from "./content-status-badge";

type Props = {
  /** The form's id prefix, as its fields use it (news, gig, release…). */
  idPrefix: string;
  /** The item's admin address; its routes (save, preview, publish, discard, unpublish, delete) hang off it. */
  base: string;
  status: NewsStatus;
  /** Whether the item has been published (is live or scheduled). */
  published: boolean;
  /** Whether it has changes not yet published. */
  hasDraft: boolean;
  access: ArtistAccess;
  approval: ItemApproval | null;
  /** Where the published item is on the Artist's Site, when it is live and a Detail layout shows it. */
  viewOnSite?: string | null;
  /** Post again (social), when the item can be posted. */
  postAgainHref?: string | null;
  /** Words beside the status, such as "Goes live 1 June 2026, 19:00". */
  facts?: ReactNode;
  /** The form's fields shown in the side panel: publishing date, cover image, tags, URL name. */
  side?: ReactNode;
  /** The writing fields. */
  children: ReactNode;
};

/** The side panel's form-less actions post through forms outside the item's form (forms can't nest). */
const actionForm = (idPrefix: string, action: string) => `${idPrefix}-${action}-form`;

/**
 * A Content item's edit screen (News post, Gig, Release, galleries, Song): from 1024px the writing
 * fields on the left and, on the right, a panel with where the item stands, its publishing fields and
 * actions (View on Site, Post again, Discard, Unpublish, Delete); below that the panel follows the
 * fields. The save bar (Save draft, Preview, Publish) runs across the foot of both, always in view.
 */
export function ContentEditor({ idPrefix, base, status, published, hasDraft, access, approval, viewOnSite, postAgainHref, facts, side, children }: Props) {
  const canPublish = roleAllows(access, "publish-content");
  const canDiscard = hasDraft && published;
  const canUnpublish = published && canPublish;
  const panelTitle = `${idPrefix}-panel-title`;
  return (
    <>
      <form method="post" action={`${base}/save`} noValidate className="grid gap-x-6 gap-y-8 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="grid max-w-3xl min-w-0 gap-4">{children}</div>
        {/* Sticks beside the fields, scrolling on its own when taller than the space between the top bar and the save bar. */}
        <aside
          aria-labelledby={panelTitle}
          className="grid max-w-3xl min-w-0 gap-4 rounded-xl border bg-card p-4 lg:sticky lg:top-[calc(var(--admin-header-height,57px)+1.5rem)] lg:max-h-[calc(100dvh-var(--admin-header-height,57px)-7.5rem)] lg:overflow-y-auto"
        >
          <h2 id={panelTitle} className="text-base font-semibold">
            Publishing
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <ContentStatusBadge status={status} />
            {facts}
          </div>
          {side}
          <div className="grid gap-2 border-t pt-4 [&>*]:w-full">
            {viewOnSite ? (
              <Button asChild variant="outline">
                <a href={viewOnSite} target="_blank" rel="noopener">
                  View on Site<span className="sr-only"> (opens in a new tab)</span>
                </a>
              </Button>
            ) : null}
            {postAgainHref ? (
              <Button asChild variant="outline">
                <Link href={postAgainHref}>Post again…</Link>
              </Button>
            ) : null}
            {canDiscard ? (
              <Button type="submit" form={actionForm(idPrefix, "discard")} variant="outline">
                Discard unpublished changes
              </Button>
            ) : null}
            {canUnpublish ? (
              <Button type="submit" form={actionForm(idPrefix, "unpublish")} variant="outline">
                Unpublish
              </Button>
            ) : null}
            {!published || canPublish ? (
              <Button asChild variant="destructive-outline">
                <Link href={`${base}/delete`}>Delete…</Link>
              </Button>
            ) : null}
          </div>
        </aside>
        <ContentSaveBar base={base} access={access} approval={approval} className="lg:col-span-2" />
      </form>
      {canDiscard ? <form id={actionForm(idPrefix, "discard")} method="post" action={`${base}/discard`} hidden /> : null}
      {canUnpublish ? <form id={actionForm(idPrefix, "unpublish")} method="post" action={`${base}/unpublish`} hidden /> : null}
    </>
  );
}
