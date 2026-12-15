"use client";

import { usePathname } from "next/navigation";
import { Button } from "../ui/button";
import { ProblemScreen, workspaceOfPath } from "./problem-screen";

type Props = {
  /** What Next passes an error boundary; the digest is what the server's log line carries. */
  error: Error & { digest?: string };
  /** Next's retry: fetches the failed screen again and re-renders it. */
  retry: () => void;
  /** In the app shell, or on its own when the shell itself failed. */
  inShell: boolean;
};

/** The admin's error screen (#253), shared by both of its error boundaries. */
export function AdminErrorScreen({ error, retry, inShell }: Props) {
  const path = usePathname();
  return (
    <>
      <title>Something went wrong</title>
      <ProblemScreen
        title="Something went wrong"
        slug={workspaceOfPath(path)}
        path={path}
        reference={error.digest}
        inShell={inShell}
        action={
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        }
      >
        <p>
          {inShell ? "This screen" : "The admin"} couldn&rsquo;t be shown. Anything you saved before this happened is
          still saved, so try again or go back to the Overview.
        </p>
      </ProblemScreen>
    </>
  );
}
