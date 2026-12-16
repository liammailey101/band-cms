import type { ReactNode } from "react";

/**
 * What an admin list shows while it has nothing in it at all (not when filters match nothing): a short
 * explanation and the main ways to fill it, in place of the filter bar, count and table.
 */
export function EmptyList({ title, children, actions, id = "empty-list-title" }: { title: string; children?: ReactNode; actions?: ReactNode; /** The heading's id, when a screen has more than one list. */ id?: string }) {
  return (
    <section aria-labelledby={id} className="grid justify-items-start gap-3 rounded-lg border border-dashed bg-card px-6 py-10">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children ? <div className="max-w-prose text-muted-foreground">{children}</div> : null}
      {actions ? <div className="mt-2 flex flex-wrap items-center gap-3">{actions}</div> : null}
    </section>
  );
}
