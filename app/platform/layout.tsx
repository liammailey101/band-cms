import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/inter-tight";
import "../admin/admin.css";
import { themePreference } from "@/admin/theme-preference";

export const metadata: Metadata = { title: { template: "%s · Band CMS Platform", default: "Band CMS Platform" }, robots: { index: false, follow: false } };

/**
 * Every Platform admin screen (ADR 0012), at `platform.<PLATFORM_DOMAIN>`: the
 * customer admin's styles with a deep purple accent (`data-accent`).
 */
export default async function PlatformLayout({ children }: { children: ReactNode }) {
  return (
    <div data-theme={await themePreference()} data-accent="platform" className="min-h-screen bg-background font-sans text-sm text-foreground">
      <a
        href="#main"
        data-skip-link
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Skip to main content
      </a>
      {children}
    </div>
  );
}
