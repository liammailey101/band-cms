"use client";

import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import { Button } from "../../admin/ui/button";

type Props = {
  /** "register" makes a new passkey (first sign-in); "sign-in" uses one made before. */
  mode: "register" | "sign-in";
  label: string;
  /** Where to ask for the browser's options, and where to send its answer (both JSON posts). */
  optionsUrl: string;
  verifyUrl: string;
};

/**
 * Makes or uses a passkey for the Platform admin's second step. Hidden where
 * the browser can't use passkeys (the authenticator-app way is on the same
 * screen). Problems are announced in a live region beside the button.
 */
export function PasskeyButton({ mode, label, optionsUrl, verifyUrl }: Props) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => setSupported(browserSupportsWebAuthn()), []);

  async function go() {
    setWorking(true);
    setProblem("");
    try {
      const options = await fetch(optionsUrl, { method: "POST" });
      if (!options.ok) throw new Error((await options.json().catch(() => null))?.message ?? "");
      const optionsJSON = await options.json();
      const answer = mode === "register" ? await startRegistration({ optionsJSON }) : await startAuthentication({ optionsJSON });
      const verified = await fetch(verifyUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(answer) });
      const result = await verified.json().catch(() => null);
      if (!verified.ok || !result?.next) throw new Error(result?.message ?? "");
      window.location.assign(result.next);
    } catch (error) {
      const cancelled = error instanceof Error && error.name === "NotAllowedError";
      setProblem(cancelled ? "The passkey wasn't used. Try again when you're ready." : (error instanceof Error && error.message) || "That passkey couldn't be checked. Try again, or use another way to sign in.");
      setWorking(false);
    }
  }

  if (supported === false) return <p className="text-muted-foreground">This browser can&apos;t use passkeys here.</p>;
  return (
    <div className="grid gap-2">
      <Button type="button" variant={mode === "register" ? "outline" : "default"} onClick={go} disabled={working || supported === null} aria-describedby="passkey-problem">
        {working ? "Waiting for your passkey…" : label}
      </Button>
      <p id="passkey-problem" role="status" className="text-sm font-medium text-destructive empty:hidden">
        {problem}
      </p>
    </div>
  );
}
