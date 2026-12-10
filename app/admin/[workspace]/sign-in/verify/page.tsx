import type { Metadata } from "next";
import { adminPath, requireWorkspace } from "@/admin/request-context";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ token?: string }>;
};

export const metadata: Metadata = { title: "Sign in", referrer: "no-referrer" };

/**
 * Where an emailed link lands. Signing in takes a button press, so email
 * scanners that open links in advance cannot use up the single-use link.
 */
export default async function VerifyPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const { token = "" } = await searchParams;
  const workspace = await requireWorkspace(slug);

  return (
    <>
      <h1>{`Sign in to ${workspace.name}`}</h1>
      <form method="post" action={adminPath(slug, "/sign-in/confirm")}>
        <input type="hidden" name="token" value={token} />
        <button type="submit">Sign in</button>
      </form>
    </>
  );
}
