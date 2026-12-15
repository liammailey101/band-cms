import { adminPath } from "../paths";

/**
 * Over every admin screen while Platform staff View as (ADR 0013): says it is
 * read-only, whose view it is and until when, with the way out. In the
 * Platform admin's purple accent.
 */
export function ViewAsBanner({ slug, workspaceName, by, expiresAt, emergency }: { slug: string; workspaceName: string; by: string; expiresAt: Date; emergency: boolean }) {
  const until = expiresAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
  return (
    <div data-view-as-banner data-accent="platform" role="region" aria-label="View as" className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-primary px-4 py-2 text-primary-foreground lg:px-8">
      <p className="min-w-0 flex-1">
        <strong className="font-semibold">{`Viewing ${workspaceName} as an owner, read-only.`}</strong>{" "}
        {`Started by ${by}${emergency ? " in an emergency" : ""}. Nothing can be changed. Ends at ${until}.`}
      </p>
      <form method="post" action={adminPath(slug, "/view-as/exit")}>
        <button type="submit" className="h-8 rounded-md border border-primary-foreground px-3 font-medium hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-foreground">
          Exit View as
        </button>
      </form>
    </div>
  );
}
