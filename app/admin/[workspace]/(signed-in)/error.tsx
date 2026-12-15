"use client";

import { usePathname } from "next/navigation";
import { ProblemScreen, workspaceOfPath } from "@/admin/components/problem-screen";
import { Button } from "@/admin/ui/button";

/** An admin screen that failed (#253): inside the app shell, with Try again and the error's reference. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const path = usePathname();
  return (
    <>
      <title>Something went wrong</title>
      <ProblemScreen
        title="Something went wrong"
        slug={workspaceOfPath(path)}
        path={path}
        reference={error.digest}
        action={
          <Button type="button" variant="outline" onClick={reset}>
            Try again
          </Button>
        }
      >
        <p>This screen couldn&rsquo;t be shown. Nothing you saved has been lost.</p>
      </ProblemScreen>
    </>
  );
}
