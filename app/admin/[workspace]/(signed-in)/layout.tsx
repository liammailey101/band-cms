import type { ReactNode } from "react";
import { headers } from "next/headers";
import { adminPath, requireStaff } from "@/admin/request-context";
import { AdminShell } from "@/admin/shell/admin-shell";
import { shellContext } from "@/admin/shell/shell-context";
import { themePreference } from "@/admin/theme-preference";
import { getDb } from "@/db/client";
import { paymentDue } from "@/billing/payment-due";
import { PaymentDueNotice } from "@/admin/components/payment-due-notice";
import { StandingNotice } from "@/admin/components/standing-notice";
import { ViewAsBanner } from "@/admin/components/view-as-banner";
import { workspaceStanding } from "@/billing/standing";
import { REQUESTED_PATH_HEADER } from "@/routing/route-request";

type Props = { children: ReactNode; params: Promise<{ workspace: string }> };

/** Every signed-in admin screen, inside the app shell: navigation, who is signed in, theme and sign-out. Pages also call requireStaff themselves. */
export default async function SignedInLayout({ children, params }: Props) {
  const slug = (await params).workspace;
  const { staff, workspace, viewAs } = await requireStaff(slug);
  const path = (await headers()).get(REQUESTED_PATH_HEADER) ?? adminPath(slug);
  const { artists, artist, artistInPath, item, approves, makesSites } = await shellContext(getDb(), staff, slug, path);
  const [due, standing] = await Promise.all([staff.isOwner ? paymentDue(getDb(), workspace.id) : null, workspaceStanding(getDb(), workspace.id)]);

  return (
    <AdminShell slug={slug} path={path} workspace={workspace} staff={staff} theme={await themePreference()} artists={artists} artist={artist} artistInPath={artistInPath} item={item} approves={approves} makesSites={makesSites}
      banner={viewAs ? <ViewAsBanner slug={slug} workspaceName={workspace.name} {...viewAs} /> : null}
    >
      <StandingNotice slug={slug} isOwner={staff.isOwner} {...standing} />
      {due && !standing.suspendedFor ? <PaymentDueNotice slug={slug} daysLeft={due.daysLeft} /> : null}
      {children}
    </AdminShell>
  );
}
