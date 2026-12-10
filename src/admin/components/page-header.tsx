import Link from "next/link";
import type { ReactNode } from "react";

/**
 * A screen's title, with an optional link back up, a line of description
 * (status badge, meta) and actions on the right, such as Preview then Publish.
 */
export function PageHeader({
  title,
  back,
  actions,
  children,
}: {
  title: string;
  back?: { href: string; label: string };
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="grid min-w-0 gap-2">
        {back ? (
          <Link href={back.href} className="text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            {`← ${back.label}`}
          </Link>
        ) : null}
        <h1 className="text-3xl leading-[1.1] font-semibold">{title}</h1>
        {children ? <div className="text-muted-foreground">{children}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
