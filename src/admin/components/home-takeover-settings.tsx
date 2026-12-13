import Link from "next/link";
import { siteDateTimeValue } from "@/content/dates";
import { describeTakeover, type BookedTakeover } from "@/sites/home-takeover";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { FIELD_GROUP } from "./field";
import { WhenInput } from "./when-input";
import { Notice } from "./notice";

/**
 * A Page's Home takeover booking, in its Page settings (CONTEXT.md: Home takeover): when it shows at
 * the home address instead of the home Page. On the home Page itself, which Pages are booked to take
 * it over. Bookings save at once; the Page shows only while it is published.
 */
export function HomeTakeoverSettings({
  action,
  pageId,
  isHome,
  isPublished,
  plus,
  takeovers,
  errorOn,
  pagePath,
  done,
}: {
  action: string;
  pageId: string;
  isHome: boolean;
  isPublished: boolean;
  plus: boolean;
  takeovers: BookedTakeover[];
  errorOn: (name: string) => string | null;
  /** Where another Page's builder is, by id. */
  pagePath: (id: string) => string;
  done?: "booked" | "cancelled";
}) {
  const own = takeovers.find((t) => t.pageId === pageId);
  const others = takeovers.filter((t) => t.pageId !== pageId);
  const list = (items: BookedTakeover[]) => (
    <ul className="grid gap-1 text-sm">
      {items.map((t) => (
        <li key={t.pageId}>
          <Link href={pagePath(t.pageId)} className="underline underline-offset-4">
            {describeTakeover(t)}
          </Link>
          {t.isLive ? null : <span className="text-warning">{" (not published: it won't show until it is)"}</span>}
        </li>
      ))}
    </ul>
  );
  return (
    <section aria-labelledby="takeover-title" className="grid gap-3 border-t pt-4">
      <h4 id="takeover-title" tabIndex={-1} className="font-heading text-sm font-semibold">
        Home takeover
      </h4>
      {done ? <Notice>{done === "booked" ? "Booked. It shows at the home address between those times." : "Booking cancelled."}</Notice> : null}
      {isHome ? (
        takeovers.length > 0 ? (
          <>
            <p className="text-sm text-muted-foreground">These Pages are booked to show here instead of this Page (UK time):</p>
            {list(takeovers)}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No Page is booked to take over the home address. Book one from that Page&apos;s settings.</p>
        )
      ) : !plus ? (
        <p className="text-sm text-muted-foreground">
          Show this Page at the home address between two times, such as a launch or splash page. Home takeovers come with the Plus Plan, which the Workspace owner
          chooses on the Billing screen.
        </p>
      ) : (
        <>
          <p id="takeover-hint" className="text-sm text-muted-foreground">
            Show this Page at the home address between two times (UK time), such as a launch or splash page. The usual home Page comes back by itself at the end.
            Saved at once.
          </p>
          {own && !isPublished ? <p className="text-sm font-medium text-warning">This Page isn&apos;t published yet: publish it before the takeover starts.</p> : null}
          <form method="post" action={action} noValidate className="grid gap-3">
            <WhenField id="page-takeoverStartsAt" name="takeoverStartsAt" label="Starts (UK time)" defaultValue={own ? siteDateTimeValue(own.startsAt) : ""} error={errorOn("takeoverStartsAt")} />
            <WhenField id="page-takeoverEndsAt" name="takeoverEndsAt" label="Ends (UK time)" defaultValue={own ? siteDateTimeValue(own.endsAt) : ""} error={errorOn("takeoverEndsAt")} />
            <Button type="submit" variant="secondary" className="justify-self-start">
              {own ? "Change booking" : "Book takeover"}
            </Button>
          </form>
          {own ? (
            <form method="post" action={action}>
              <input type="hidden" name="cancel" value="1" />
              <Button type="submit" variant="outline" size="sm">
                Cancel booking
              </Button>
            </form>
          ) : null}
          {others.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">Other Pages already booked (bookings can&apos;t overlap):</p>
              {list(others)}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

/** A date-and-time box with the takeover hint read out with it, and its problem above it. */
function WhenField({ id, name, label, defaultValue, error }: { id: string; name: string; label: string; defaultValue: string; error: string | null }) {
  return (
    <div data-invalid={error ? "" : undefined} className={FIELD_GROUP}>
      <Label htmlFor={id}>{label}</Label>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <WhenInput
        id={id}
        name={name}
        type="datetime-local"
        defaultValue={defaultValue}
        aria-describedby={error ? `${id}-error takeover-hint` : "takeover-hint"}
        aria-invalid={error ? true : undefined}
      />
    </div>
  );
}
