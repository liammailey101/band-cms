import type { Metadata } from "next";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Button } from "@/admin/ui/button";
import { getDb } from "@/db/client";
import { PasskeyButton } from "@/platform/components/passkey-button";
import { PlatformSignInCard } from "@/platform/components/platform-sign-in-card";
import { platformErrorMessage } from "@/platform/platform-error";
import { currentPlatformSession } from "@/platform/request-context";
import { hasSecondStep, totpSetupSecret } from "@/platform/sign-in";
import { groupedSecret, totpUri } from "@/platform/totp";

type Props = { searchParams: Promise<{ error?: string }> };

export const metadata: Metadata = { title: "Second step" };

/**
 * After the emailed link: set up a passkey or authenticator app the first
 * time, or use the one set up before (ADR 0012).
 */
export default async function SecondStepPage({ searchParams }: Props) {
  const { error } = await searchParams;
  const found = await currentPlatformSession();
  if (!found) redirect("/sign-in?error=sign-in-ended");
  if (found.session.stage === "signed-in") redirect("/");
  const problem = platformErrorMessage(error);
  const codeProblem = error === "code-wrong" ? problem : null;
  const otherProblem = error === "code-wrong" ? null : problem;

  if (hasSecondStep(found)) {
    return (
      <PlatformSignInCard title="Confirm it's you">
        <FormError message={otherProblem} />
        {found.passkeyCount > 0 ? <PasskeyButton mode="sign-in" label="Use my passkey" optionsUrl="/sign-in/passkey/options" verifyUrl="/sign-in/passkey/verify" /> : null}
        {found.staff.totpSecret ? (
          <form method="post" action="/sign-in/code" className="grid gap-4">
            <Field id="code" name="code" label="Code from your authenticator app" hint="6 digits" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required error={codeProblem} />
            <Button type="submit">Sign in</Button>
          </form>
        ) : null}
        <p className="text-muted-foreground">Lost your passkey or phone? Ask a Platform owner to reset your second step.</p>
      </PlatformSignInCard>
    );
  }

  const secret = await totpSetupSecret(getDb(), found);
  const qr = await QRCode.toString(totpUri(secret, found.staff.email), { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return (
    <PlatformSignInCard title="Set up your second step">
      <p>Each time you sign in you&apos;ll use a passkey or a code from an authenticator app as well as the emailed link. Choose one now.</p>
      <FormError message={otherProblem} />
      <section aria-labelledby="passkey-heading" className="grid gap-2">
        <h2 id="passkey-heading" className="font-semibold">
          Use a passkey
        </h2>
        <p className="text-muted-foreground">Your device&apos;s fingerprint, face or screen lock, or a security key.</p>
        <PasskeyButton mode="register" label="Make a passkey" optionsUrl="/sign-in/passkey/register-options" verifyUrl="/sign-in/passkey/register" />
      </section>
      <section aria-labelledby="app-heading" className="grid gap-3 border-t pt-4">
        <h2 id="app-heading" className="font-semibold">
          Or use an authenticator app
        </h2>
        <p className="text-muted-foreground">Scan this code with the app, or type the key into it, then enter the 6 digits it shows.</p>
        <div role="img" aria-label="QR code for your authenticator app" className="size-44 rounded-md bg-white p-1 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />
        <p>
          Key: <code className="font-mono text-[13px] break-all" data-totp-secret={secret}>{groupedSecret(secret)}</code>
        </p>
        <form method="post" action="/sign-in/set-up-code" className="grid gap-4">
          <Field id="code" name="code" label="Code from your authenticator app" hint="6 digits" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required error={codeProblem} />
          <Button type="submit">Finish setting up</Button>
        </form>
      </section>
    </PlatformSignInCard>
  );
}
