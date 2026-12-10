import Link from "next/link";
import type { ReactNode } from "react";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";

type Props = { children: ReactNode; params: Promise<{ workspace: string }> };

/** Every signed-in admin screen: navigation, who is signed in, and sign-out. Pages also call requireStaff themselves. */
export default async function SignedInLayout({ children, params }: Props) {
  const slug = (await params).workspace;
  const { staff, workspace } = await requireStaff(slug);

  return (
    <>
      <header className="border-b">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
          <Link href={adminPath(slug)} className="font-semibold">
            {workspace.name}
          </Link>
          <nav aria-label="Admin" className="flex gap-4 text-sm">
            <Link href={adminPath(slug)} className="underline-offset-4 hover:underline">
              Artists
            </Link>
            {staff.isOwner ? (
              <Link href={adminPath(slug, "/staff")} className="underline-offset-4 hover:underline">
                Staff and roles
              </Link>
            ) : null}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="text-muted-foreground">{`Signed in as ${staff.email}`}</span>
            <form method="post" action={adminPath(slug, "/sign-out")}>
              <Button type="submit" variant="outline" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-4xl px-6 py-10">
        {children}
      </main>
    </>
  );
}
