import { ProblemScreen } from "@/admin/components/problem-screen";

/** Page not found outside a Workspace's app shell, such as a Workspace address that doesn't exist (#253). */
export default function AdminNotFound() {
  return (
    <>
      <title>Page not found</title>
      <ProblemScreen title="Page not found" slug={null} path="/" inShell={false}>
        <p>There is nothing at this address. Check the link you were sent, or ask the person who runs your Workspace for its admin address.</p>
      </ProblemScreen>
    </>
  );
}
