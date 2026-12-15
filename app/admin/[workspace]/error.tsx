"use client";

import { usePathname } from "next/navigation";
import { ProblemScreen, workspaceOfPath } from "@/admin/components/problem-screen";
import { Button } from "@/admin/ui/button";

/** The admin failed before its app shell could be shown (#253): the same screen, on its own. */
export default function AdminShellError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const path = usePathname();
  return (
    <>
      <title>Something went wrong</title>
      <ProblemScreen
        title="Something went wrong"
        slug={workspaceOfPath(path)}
        path={path}
        reference={error.digest}
        inShell={false}
        action={
          <Button type="button" variant="outline" onClick={reset}>
            Try again
          </Button>
        }
      >
        <p>The admin couldn&rsquo;t be shown. Nothing you saved has been lost.</p>
      </ProblemScreen>
    </>
  );
}
