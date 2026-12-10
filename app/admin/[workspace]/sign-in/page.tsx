import type { Metadata } from "next";
import { adminPath, requireWorkspace } from "@/admin/request-context";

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
    <>
      <h1>{`Sign in to ${workspace.name}`}</h1>
      {sent ? (
        <p role="status">
          If that address belongs to Staff of this Workspace, a sign-in link is on its way. It works once, for
          15 minutes.
        </p>
      ) : (
        <>
          {failed ? (
            <p role="alert">That sign-in link has expired or has already been used. Ask for a new one.</p>
          ) : null}
          <form method="post" action={adminPath(slug, "/sign-in/send")}>
            <label>
              Email address <input type="email" name="email" required autoComplete="email" />
            </label>{" "}
            <button type="submit">Email me a sign-in link</button>
          </form>
        </>
      )}
    </>
  );
}
