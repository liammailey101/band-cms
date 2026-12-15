import { headers } from "next/headers";
import type { ReactNode } from "react";
import { themePreference } from "@/admin/theme-preference";
import { requirePlatformStaff } from "@/platform/request-context";
import { getDb } from "@/db/client";
import { platformPathItem } from "@/platform/shell/platform-path-item";
import { PlatformShell } from "@/platform/shell/platform-shell";
import { REQUESTED_PATH_HEADER } from "@/routing/route-request";

/** Every signed-in Platform admin screen, inside its shell. Pages also call requirePlatformStaff themselves. */
export default async function PlatformSignedInLayout({ children }: { children: ReactNode }) {
  const staff = await requirePlatformStaff();
  const path = (await headers()).get(REQUESTED_PATH_HEADER) ?? "/";
  return (
    <PlatformShell path={path} staff={staff} theme={await themePreference()} item={await platformPathItem(getDb(), path)}>
      {children}
    </PlatformShell>
  );
}
