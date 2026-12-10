import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/inter-tight";
import "./admin.css";
import { themePreference } from "@/admin/theme-preference";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * Every admin screen. Its styles (Tailwind, shadcn/ui, self-hosted Inter and
 * Inter Tight) load here only, never on band Sites. `data-theme` carries this
 * browser's Light, Dark or System choice.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div data-theme={await themePreference()} className="min-h-screen bg-background font-sans text-sm text-foreground">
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
