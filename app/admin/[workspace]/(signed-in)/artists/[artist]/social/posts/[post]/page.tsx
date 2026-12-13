import type { Metadata } from "next";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { WhenInput } from "@/admin/components/when-input";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { socialTextField } from "@/admin/social-fields";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDateTime, siteDateTimeValue } from "@/content/dates";
import { getDb } from "@/db/client";
import { NETWORK_NAMES, scheduledSocialPost } from "@/social/posts";

type Props = {
  params: Promise<{ workspace: string; artist: string; post: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Scheduled Social post", await searchParams) };
}

/** A scheduled Social post: change its time and texts, or cancel it, until it goes. */
export default async function ScheduledPostScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, post: postId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const post = await scheduledSocialPost(getDb(), staff, artistId, postId).catch(notFoundOnRefusal);
  const social = adminPath(slug, `/artists/${artistId}/social`);
  const base = `${social}/posts/${post.id}`;
  const problems = problemsFromQuery(query);
  const errorFor = (field: string) => problems.find((p) => p.field === field)?.message ?? null;
  const sendAtError = errorFor("sendAt");

  return (
    <>
      <PageHeader title={`Scheduled Social post: ${post.itemTitle}`} back={{ href: `${social}#social-log`, label: "Social accounts" }}>
        {`Goes ${formatSiteDateTime(post.sendAt)} (UK time).`}
        {post.link ? ` Links to ${post.link}` : null}
      </PageHeader>
      <FormChecks idPrefix="scheduled" problems={problems}>
        <form method="post" action={`${base}/save`} noValidate className="grid max-w-3xl gap-4">
          <div data-invalid={sendAtError ? "" : undefined} className={FIELD_GROUP}>
            <Label htmlFor="scheduled-sendAt">Date and time to post (UK time)</Label>
            {sendAtError ? (
              <p id="scheduled-sendAt-error" className="text-sm font-medium text-destructive">
                {sendAtError}
              </p>
            ) : null}
            <WhenInput
              id="scheduled-sendAt"
              name="sendAt"
              type="datetime-local"
              defaultValue={siteDateTimeValue(post.sendAt)}
              aria-describedby={sendAtError ? "scheduled-sendAt-error" : undefined}
              aria-invalid={sendAtError ? true : undefined}
            />
          </div>
          {post.targets.map((target) => {
            const name = socialTextField(target.network);
            const error = errorFor(name);
            return (
              <div key={target.network} data-invalid={error ? "" : undefined} className={FIELD_GROUP}>
                <Label htmlFor={`scheduled-${name}`}>{`Text for ${NETWORK_NAMES[target.network]}`}</Label>
                <p id={`scheduled-${name}-hint`} className="text-sm text-muted-foreground">
                  {`Up to ${target.limit.toLocaleString("en-GB")} characters.`}
                </p>
                {error ? (
                  <p id={`scheduled-${name}-error`} className="text-sm font-medium text-destructive">
                    {error}
                  </p>
                ) : null}
                <Textarea
                  id={`scheduled-${name}`}
                  name={name}
                  rows={4}
                  maxLength={target.limit}
                  defaultValue={target.text}
                  aria-describedby={error ? `scheduled-${name}-error scheduled-${name}-hint` : `scheduled-${name}-hint`}
                  aria-invalid={error ? true : undefined}
                />
              </div>
            );
          })}
          <Button type="submit" className="justify-self-start">
            Save changes
          </Button>
        </form>
      </FormChecks>
      <SectionCard title="Cancel" className="mt-10 max-w-xl">
        <form method="post" action={`${base}/cancel`}>
          <Button type="submit" variant="destructive-outline">
            Cancel this post
          </Button>
        </form>
      </SectionCard>
    </>
  );
}
