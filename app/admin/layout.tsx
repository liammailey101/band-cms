import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <main style={{ maxWidth: 32 * 16, margin: "4rem auto", fontFamily: "system-ui" }}>{children}</main>;
}
