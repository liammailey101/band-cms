import type { Metadata } from "next";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { adminPath, requireStaff } from "@/admin/request-context";
import { shellContext } from "@/admin/shell/shell-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { PLAN_NAMES, isPlan } from "@/billing/pricing";
import { getDb } from "@/db/client";
import { HELP_MESSAGE_MAX, hasPrioritySupport, replyPromise, sitesForHelp } from "@/support/help";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Get help", await searchParams) };
}

const planName = (plan: string) => (isPlan(plan) ? PLAN_NAMES[plan] : plan.charAt(0).toUpperCase() + plan.slice(1));

/** Get help (issue #218): ask Band CMS support, from any admin screen; the request carries the Workspace, Site, page and Plan. */
export default async function HelpPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const { staff } = await requireStaff(slug);
  const db = getDb();
  // The screen asked from: only an admin path in this Workspace.
  const from = query.from?.startsWith(`/${slug}`) && !query.from.startsWith("//") ? query.from.slice(0, 500) : adminPath(slug);
  const [sites, context] = await Promise.all([sitesForHelp(db, staff), shellContext(db, staff, slug, from)]);
  const chosen = query.site ?? context.artist?.siteId ?? (sites.length === 1 ? sites[0].id : "");
  const messageError = problems.find((p) => p.field === "message")?.message;

  return (
    <>
      <PageHeader title="Get help">Ask the Band CMS team. We reply by email to {staff.email}.</PageHeader>
      {query.sent ? (
        <Notice className="mb-6 max-w-2xl">{`Sent. We'll reply ${replyPromise(query.sent === "priority")}.`}</Notice>
      ) : null}
      <FormChecks idPrefix="help" problems={problems}>
        <SectionCard title="What do you need help with?" className="max-w-2xl">
          <p className="mb-4 text-sm text-muted-foreground">
            {`Pro Sites get priority support: a reply ${replyPromise(true)}. Everyone else gets a reply ${replyPromise(false)}.`}
          </p>
          <form method="post" action={adminPath(slug, "/help/send")} noValidate className="grid gap-4">
            <input type="hidden" name="page" value={from} />
            <SelectField
              id="help-site"
              name="site"
              label="Which Site is it about?"
              defaultValue={chosen}
              options={[
                { value: "", label: "None, or more than one" },
                ...sites.map((site) => ({
                  value: site.id,
                  label: `${site.artistName}: ${site.name} (${planName(site.plan)}${hasPrioritySupport(site.plan) ? ", priority support" : ""})`,
                })),
              ]}
              error={problems.find((p) => p.field === "site")?.message}
              summarised
            />
            <div data-invalid={messageError ? "" : undefined} className={FIELD_GROUP}>
              <Label htmlFor="help-message">Your question or problem</Label>
              <p id="help-message-hint" className="text-sm text-muted-foreground">
                Say what you were trying to do and what happened. We'll see which screen you came from.
              </p>
              {messageError ? (
                <p id="help-message-error" className="text-sm font-medium text-destructive">
                  {messageError}
                </p>
              ) : null}
              <Textarea
                id="help-message"
                name="message"
                rows={8}
                maxLength={HELP_MESSAGE_MAX}
                required
                aria-describedby={[messageError ? "help-message-error" : "", "help-message-hint"].filter(Boolean).join(" ")}
                aria-invalid={messageError ? true : undefined}
              />
            </div>
            <Button type="submit" className="justify-self-start">
              Send to support
            </Button>
          </form>
        </SectionCard>
      </FormChecks>
    </>
  );
}
