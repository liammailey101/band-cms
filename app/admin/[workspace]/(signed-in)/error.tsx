"use client";

import { AdminErrorScreen } from "@/admin/components/admin-error-screen";

/** An admin screen that failed (#253): inside the app shell, with Try again and the error's reference. */
export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <AdminErrorScreen error={error} retry={retry} inShell />;
}
