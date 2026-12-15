import type { Metadata } from "next";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { PLATFORM_ROLE_NAMES } from "@/platform/platform-staff";
import { requirePlatformStaff } from "@/platform/request-context";

export const metadata: Metadata = { title: "Overview" };

/** The Platform admin's home. */
export default async function PlatformHome() {
  const staff = await requirePlatformStaff();
  return (
    <>
      <PageHeader title={`Hello, ${staff.name}`}>{`You're signed in as ${PLATFORM_ROLE_NAMES[staff.role]}. Sessions last 8 hours.`}</PageHeader>
      <SectionCard title="The Platform admin">
        <p>This is where Band CMS staff look after every Workspace, Site, Plan and bill. Changes made here are shown to the Workspaces they affect.</p>
      </SectionCard>
    </>
  );
}
