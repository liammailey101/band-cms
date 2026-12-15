import { headers } from "next/headers";
import { ProblemScreen, workspaceOfPath } from "@/admin/components/problem-screen";
import { REQUESTED_PATH_HEADER } from "@/routing/route-request";

/** Page not found inside the app shell (#253): an address no screen has, or something a screen can't find. */
export default async function AdminNotFound() {
  const path = (await headers()).get(REQUESTED_PATH_HEADER) ?? "/";
  return (
    <>
      <title>Page not found</title>
      <ProblemScreen title="Page not found" slug={workspaceOfPath(path)} path={path}>
        <p>There is nothing at this address. It may have been moved or deleted, or the link may be mistyped.</p>
      </ProblemScreen>
    </>
  );
}
