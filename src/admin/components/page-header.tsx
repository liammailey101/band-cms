import Link from "next/link";
import type { ReactNode } from "react";

/** A screen's title, with an optional link back up and a line of description. */
export function PageHeader({ title, back, children }: { title: string; back?: { href: string; label: string }; children?: ReactNode }) {
  return (
    <div className="mb-6 grid gap-2">
      {back ? (
        <Link href={back.href} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          {`← ${back.label}`}
        </Link>
      ) : null}
      <h1 className="text-3xl leading-[1.1] font-semibold">{title}</h1>
      {children ? <div className="text-muted-foreground">{children}</div> : null}
    </div>
  );
}
