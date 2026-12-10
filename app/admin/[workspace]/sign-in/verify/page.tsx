import type { Metadata } from "next";
import { SignInCard } from "@/admin/components/sign-in-card";
import { adminPath, requireWorkspace } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ token?: string }>;
};

/**
 * "same-origin": the link's token never goes to another site in a referrer,
 * while the Sign in post still carries this site's Origin. With
 * "no-referrer" browsers send `Origin: null`, which the cross-site check
 * (isCrossSitePost) rightly refuses.
 */
export const metadata: Metadata = { title: "Sign in", referrer: "same-origin" };

/**
 * Where an emailed link lands. Signing in takes a button press, so email
 * scanners that open links in advance cannot use up the single-use link.
 */
export default async function VerifyPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const { token = "" } = await searchParams;
  const workspace = await requireWorkspace(slug);

  return (
    <SignInCard title={`Sign in to ${workspace.name}`} workspaceName={workspace.name}>
      <form method="post" action={adminPath(slug, "/sign-in/confirm")}>
        <input type="hidden" name="token" value={token} />
        <Button type="submit" className="w-full">
          Sign in
        </Button>
      </form>
    </SignInCard>
  );
}
