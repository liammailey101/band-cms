import type { Metadata } from "next";
import { Button } from "@/admin/ui/button";
import { PlatformSignInCard } from "@/platform/components/platform-sign-in-card";

type Props = { searchParams: Promise<{ token?: string }> };

/** "same-origin": the link's token never leaves in a referrer, while the post still carries this site's Origin. */
export const metadata: Metadata = { title: "Sign in", referrer: "same-origin" };

/** Where an emailed link lands. It takes a button press, so email scanners that open links can't use it up. */
export default async function PlatformVerifyPage({ searchParams }: Props) {
  const { token = "" } = await searchParams;
  return (
    <PlatformSignInCard title="Sign in to the Platform admin">
      <form method="post" action="/sign-in/confirm">
        <input type="hidden" name="token" value={token} />
        <Button type="submit" className="w-full">
          Continue
        </Button>
      </form>
    </PlatformSignInCard>
  );
}
