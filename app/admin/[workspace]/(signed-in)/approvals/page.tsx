import type { Metadata } from "next";
import Link from "next/link";
import { CharacterCount, FIELD_GROUP } from "@/admin/components/field";
import { counterOf } from "@/admin/forms/rules";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { EmptyList } from "@/admin/components/empty-list";
import { PageHeader } from "@/admin/components/page-header";
import { CONTENT_TYPES } from "@/admin/content-types";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/admin/ui/card";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { approvalQueue } from "@/content/approvals";
import { fanStoryQueue } from "@/fans/fan-stories";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import type { SocialNetwork } from "@/db/schema";
import { NETWORK_NAMES } from "@/social/posts";
import { socialRequestsFor } from "@/social/requests";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Approvals", await searchParams) };
}

/**
 * The Approval queue: Artist contributors' Drafts waiting for Staff, oldest
 * first, across every Artist this Staff member may approve for (owners, and
 * Editors of the Artist). Each is approved (it goes live) or sent back with a note.
 * Fan stories waiting for Approval follow, each approved (it shows on Sites) or declined.
 */
const APPROVED_SOCIAL: Record<string, string> = {
  sent: "Its Social post went out: see the Artist's social log.",
  scheduled: "Its Social post is scheduled.",
  failed: "A social network refused its Social post: the Artist's social log says why, and we've emailed you.",
  "not-sent": "Its Social post wasn't sent: social posting isn't available for it now (check the Artist's Social accounts). Post again from the item when it is.",
};

function socialRequestWords(request: { networks: readonly SocialNetwork[]; sendAt: Date | null }) {
  const networks = request.networks.map((n) => NETWORK_NAMES[n]).join(" and ");
  return request.sendAt ? `Social post to ${networks} with it, at ${formatSiteDateTime(request.sendAt)} (UK time) or when approved if later.` : `Social post to ${networks} with it, when approved.`;
}

export default async function ApprovalsScreen({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const filter = readListFilter(LIST_FILTERS.approvals, query);
  const [queue, stories] = await Promise.all([
    approvalQueue(db, staff, { filter, page: await pageRequestFor(db, staff.id, "approvals", query) }),
    fanStoryQueue(db, staff, await pageRequestFor(db, staff.id, "approval-stories", { page: query.storiesPage })),
  ]);
  const socialRequests = await socialRequestsFor(db, queue.items.map((item) => item.id));
  // A note's problem links to that Approval's note box.
  const problems = problemsFromQuery(query).map((problem) => (problem.field === "note" && query.approval ? { ...problem, id: `note-${query.approval}` } : problem));
  const noteError = problems.find((problem) => problem.field === "note")?.message ?? null;

  return (
    <>
      <PageHeader title="Approvals" />
      {query.approved ? <Notice className="mb-6">{`Approved. It is live on every Site of the Artist.${query.social && Object.hasOwn(APPROVED_SOCIAL, query.social) ? ` ${APPROVED_SOCIAL[query.social]}` : ""}`}</Notice> : null}
      {query.sentBack ? <Notice className="mb-6">Sent back with your note. It stays a Draft until it is submitted again.</Notice> : null}
      {query.storyApproved ? <Notice className="mb-6">Fan story approved. It shows on every Site of the Artist with the Fan stories Component.</Notice> : null}
      {query.storyDeclined ? <Notice className="mb-6">Fan story declined. It won&apos;t show on any Site.</Notice> : null}
      {queue.total === 0 && !isFiltered(filter) ? null : (
        <FilterBar workspace={slug} path="/approvals" id="approvals" spec={LIST_FILTERS.approvals} filter={filter} total={queue.total} noun={["item", "items"]} keep={{ storiesPage: query.storiesPage }} />
      )}
      <FormChecks idPrefix="approvals" problems={problems}>

        {queue.total === 0 && (stories.total === 0 || isFiltered(filter)) ? (
          isFiltered(filter) ? (
            <p className="text-sm text-muted-foreground">Nothing waiting matches these filters.</p>
          ) : (
            <EmptyList title="Nothing is waiting for Approval">
              Drafts that Artist contributors submit, and fan stories that Fans send, wait here for you to approve or send back.
            </EmptyList>
          )
        ) : null}
        {queue.total === 0 ? null : (
          <>
            <ul className="grid gap-4" aria-label="Waiting for Approval">
              {queue.items.map((item) => {
                const type = CONTENT_TYPES[item.contentType];
                const href = adminPath(slug, `/artists/${item.artistId}/${type.section}/${item.itemId}`);
                const base = adminPath(slug, `/approvals/${item.id}`);
                const noteId = `note-${item.id}`;
                const invalid = noteError && query.approval === item.id ? noteError : null;
                return (
                  <li key={item.id} id={`approval-${item.id}`}>
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <h2 className="text-base">
                            <Link href={href} className="underline underline-offset-4">
                              {item.name}
                            </Link>
                          </h2>
                        </CardTitle>
                        <p className="text-sm text-muted-foreground">
                          {`${type.item} for ${item.artistName}. ${item.live ? "Changes to a live item" : "New, not live yet"}. Submitted ${formatSiteDateTime(item.submittedAt)} (UK time)${item.submitterEmail ? ` by ${item.submitterEmail}` : ""}.`}
                        </p>
                        {socialRequests.get(item.id) ? (
                          <p className="text-sm">
                            {socialRequestWords(socialRequests.get(item.id)!)}
                          </p>
                        ) : null}
                      </CardHeader>
                      <CardContent className="grid gap-4">
                        <form method="post" action={`${base}/approve`}>
                          <Button type="submit">
                            Approve and publish<span className="sr-only">{` ${item.name}`}</span>
                          </Button>
                        </form>
                        <form method="post" action={`${base}/send-back`} noValidate className="grid max-w-xl gap-2">
                          <div data-invalid={invalid ? "" : undefined} className={FIELD_GROUP}>
                            <Label htmlFor={noteId}>What needs changing</Label>
                            <p id={`${noteId}-error`} hidden={!invalid} className="text-sm font-medium text-destructive">
                              {invalid}
                            </p>
                            <Textarea
                              id={noteId}
                              name="note"
                              required
                              data-check="note"
                              data-count="note"
                              aria-invalid={invalid ? true : undefined}
                              aria-describedby={[invalid ? `${noteId}-error` : "", `${noteId}-count`].filter(Boolean).join(" ")}
                            />
                            <CharacterCount id={noteId} counter={counterOf("note", 0)} />
                          </div>
                          <Button type="submit" variant="outline" className="justify-self-start">
                            Send back<span className="sr-only">{` ${item.name}`}</span>
                          </Button>
                        </form>
                      </CardContent>
                    </Card>
                  </li>
                );
              })}
            </ul>
            <ListPager workspace={slug} path="/approvals" query={{ ...filter, storiesPage: query.storiesPage }} list="approvals" paged={queue} noun={["item", "items"]} />
          </>
        )}
        {/* The filter bar is the queue's: while it filters, the fan stories below would look filtered too, so they wait. */}
        {stories.total > 0 && !isFiltered(filter) ? (
          <section aria-labelledby="fan-stories-heading" className="mt-8">
            <h2 id="fan-stories-heading" className="mb-4 text-lg">
              Fan stories
            </h2>
            <ul className="grid gap-4" aria-label="Fan stories waiting for Approval">
              {stories.items.map((story) => {
                const base = adminPath(slug, `/artists/${story.artistId}/fan-stories/${story.id}`);
                return (
                  <li key={story.id}>
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <h3 className="text-base">
                            <Link href={base} className="underline underline-offset-4">
                              {story.title}
                            </Link>
                          </h3>
                        </CardTitle>
                        <p className="text-sm text-muted-foreground">{`Fan story for ${story.artistName} from ${story.authorName}. Sent ${formatSiteDateTime(story.submittedAt)} (UK time).`}</p>
                      </CardHeader>
                      <CardContent className="flex flex-wrap gap-3">
                        <form method="post" action={`${base}/approve`}>
                          <input type="hidden" name="from" value="approvals" />
                          <Button type="submit">
                            Approve<span className="sr-only">{` ${story.title}`}</span>
                          </Button>
                        </form>
                        <form method="post" action={`${base}/decline`}>
                          <input type="hidden" name="from" value="approvals" />
                          <Button type="submit" variant="outline">
                            Decline<span className="sr-only">{` ${story.title}`}</span>
                          </Button>
                        </form>
                      </CardContent>
                    </Card>
                  </li>
                );
              })}
            </ul>
            <ListPager
              workspace={slug}
              path="/approvals"
              query={{ ...filter, page: query.page }}
              pageParam="storiesPage"
              list="approval-stories"
              paged={stories}
              noun={["fan story", "fan stories"]}
            />
          </section>
        ) : null}
      </FormChecks>
    </>
  );
}
