import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { Notice } from "@/admin/components/notice";
import { SignInCard } from "@/admin/components/sign-in-card";
import { adminPath, requireWorkspace } from "@/admin/request-context";
import { Alert, AlertDescription } from "@/admin/ui/alert";
import { Button } from "@/admin/ui/button";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ sent?: string; failed?: string }>;
};

export const metadata: Metadata = { title: "Sign in" };

/** A Workspace's own sign-in address: ask for an emailed sign-in link. */
export default async function SignInPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const { sent, failed } = await searchParams;
  const workspace = await requireWorkspace(slug);

  return (
    <SignInCard title={`Sign in to ${workspace.name}`} workspaceName={workspace.name}>
      {sent ? (
        <Notice>If that address belongs to Staff of this Workspace, a sign-in link is on its way. It works once, for 15
            minutes.</Notice>
      ) : (
        <>
          {failed ? (
            <Alert variant="destructive">
              <AlertDescription>That sign-in link has expired or has already been used. Ask for a new one.</AlertDescription>
            </Alert>
          ) : null}
          <form method="post" action={adminPath(slug, "/sign-in/send")} className="grid gap-4">
            <Field id="email" label="Email address" type="email" name="email" required autoComplete="email" />
            <Button type="submit">Email me a sign-in link</Button>
          </form>
        </>
      )}
    </SignInCard>
  );
}
