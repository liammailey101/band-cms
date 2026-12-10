import type { ReactNode } from "react";
import { requireStaff } from "@/admin/request-context";

type Props = { children: ReactNode; params: Promise<{ workspace: string }> };

/** Every admin screen sits in here, behind sign-in. Pages also call requireStaff themselves. */
export default async function SignedInLayout({ children, params }: Props) {
  await requireStaff((await params).workspace);
  return children;
}
