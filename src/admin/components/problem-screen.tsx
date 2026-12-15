import Link from "next/link";
import type { ReactNode } from "react";
import { adminPath } from "../paths";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";

type Props = {
  title: string;
  /** The Workspace the address belongs to, for the way back; none when it isn't known. */
  slug: string | null;
  /** The admin address that went wrong, for Get help's "from". */
  path: string;
  /** The error's digest, which the server's log line for it carries (docs/logging.md). */
  reference?: string;
  /** Another action before the way back, such as Try again. */
  action?: ReactNode;
  /** In the app shell (signed in), or on its own in a centred card (when the shell itself failed). */
  inShell?: boolean;
  children: ReactNode;
};

/**
 * What the admin shows when a screen can't be shown (#253): Page not found, or an error, in the
 * admin's own look, with a way back to the Overview and to Get help.
 */
export function ProblemScreen({ title, slug, path, reference, action, inShell = true, children }: Props) {
  const body = (
    <div className="grid max-w-[60ch] gap-4">
      <h1 className="text-3xl leading-[1.1] font-semibold">{title}</h1>
      <div className="grid gap-3 text-base">{children}</div>
      {reference ? (
        <p className="text-muted-foreground">
          If it keeps happening, ask for help and quote this reference: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px] text-foreground">{reference}</code>
        </p>
      ) : null}
      {slug ? (
        <div className="flex flex-wrap gap-2 pt-2">
          {action}
          <Button asChild>
            <Link href={adminPath(slug)}>Go to the Overview</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`${adminPath(slug, "/help")}?from=${encodeURIComponent(path)}`}>Get help</Link>
          </Button>
        </div>
      ) : action ? (
        <div className="flex flex-wrap gap-2 pt-2">{action}</div>
      ) : null}
    </div>
  );
  if (inShell) return body;
  return (
    <main id="main" className="flex min-h-screen items-center justify-center px-6 py-10">
      <Card className="w-full max-w-[520px]">
        <CardContent className="pt-6">{body}</CardContent>
      </Card>
    </main>
  );
}

/** The Workspace part of an admin address ("/midnight-mango/artists/…" → "midnight-mango"), or null. */
export function workspaceOfPath(path: string): string | null {
  const first = path.split("/")[1];
  return first && /^[a-z0-9-]+$/.test(first) ? first : null;
}
