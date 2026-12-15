"use client";

import { AdminErrorScreen } from "@/admin/components/admin-error-screen";

/** The admin failed before its app shell could be shown (#253): the same screen, on its own. */
export default function AdminShellError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <AdminErrorScreen error={error} retry={retry} inShell={false} />;
}
