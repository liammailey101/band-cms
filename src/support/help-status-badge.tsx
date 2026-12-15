import { Badge } from "../admin/ui/badge";
import { formatSiteDateTime } from "../content/dates";
import type { HelpStatus } from "../db/schema";
import { HELP_STATUS_NAMES } from "./help-inbox";

const VARIANTS = { new: "warning", waiting: "outline", closed: "muted" } as const;

/** A help request's status: New, Waiting on customer or Closed (#276). In both admins. */
export function HelpStatusBadge({ status }: { status: HelpStatus }) {
  return <Badge variant={VARIANTS[status]}>{HELP_STATUS_NAMES[status]}</Badge>;
}

/** A conversation on a help request, oldest first: the first message, then every reply. */
export function HelpConversation({ first, messages }: { first: { authorName: string; body: string; createdAt: Date }; messages: { id: string; fromCustomer: boolean; authorName: string; body: string; createdAt: Date }[]}) {
  const all = [{ id: "first", fromCustomer: true, ...first }, ...messages];
  return (
    <ol className="grid gap-4">
      {all.map((m) => (
        <li key={m.id} className={`rounded-lg border p-4 ${m.fromCustomer ? "bg-card" : "border-primary/40 bg-accent"}`}>
          <p className="mb-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{m.fromCustomer ? m.authorName : `${m.authorName}, Band CMS`}</span>
            {" · "}
            <time dateTime={m.createdAt.toISOString()}>{formatSiteDateTime(m.createdAt)}</time>
          </p>
          <p className="whitespace-pre-wrap break-words">{m.body}</p>
        </li>
      ))}
    </ol>
  );
}
