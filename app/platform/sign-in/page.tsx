import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { Button } from "@/admin/ui/button";
import { PlatformSignInCard } from "@/platform/components/platform-sign-in-card";
import { platformErrorMessage } from "@/platform/platform-error";

type Props = { searchParams: Promise<{ sent?: string; failed?: string; error?: string }> };

export const metadata: Metadata = { title: "Sign in" };

/** The Platform admin's sign-in: first, an emailed link. */
export default async function PlatformSignInPage({ searchParams }: Props) {
  const { sent, failed, error } = await searchParams;
  return (
    <PlatformSignInCard title="Sign in to the Platform admin">
      {sent ? (
        <Notice>If that address belongs to Platform staff, a sign-in link is on its way. It works once, for 15 minutes.</Notice>
      ) : (
        <>
          <FormError message={failed ? "That sign-in link has expired or has already been used, or the sign-in took too long. Ask for a new one." : platformErrorMessage(error)} />
          <form method="post" action="/sign-in/send" className="grid gap-4">
            <Field id="email" label="Email address" type="email" name="email" required autoComplete="email" />
            <Button type="submit">Email me a sign-in link</Button>
          </form>
          <p className="text-muted-foreground">After the link you&apos;ll use your passkey or authenticator app.</p>
        </>
      )}
    </PlatformSignInCard>
  );
}
