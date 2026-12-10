import { readFile } from "node:fs/promises";
import path from "node:path";
import { platformDomain, send, type HttpResponse } from "./http";

/** The app writes the emails it sends to EMAIL_OUTBOX_DIR; the tests read links from there. */
const outboxDir = process.env.EMAIL_OUTBOX_DIR ?? ".outbox";
export const adminHost = `admin.${platformDomain}`;

export async function emailsTo(to: string) {
  const lines = (await readFile(path.join(outboxDir, "outbox.jsonl"), "utf8")).trim().split("\n");
  return lines.map((l) => JSON.parse(l) as { kind?: string; to: string; link: string }).filter((m) => m.to === to);
}

export async function latestLinkFor(to: string) {
  const mine = await emailsTo(to);
  return new URL(mine[mine.length - 1].link);
}

export function sessionCookie(res: HttpResponse) {
  const setCookie = [res.headers["set-cookie"] ?? []].flat();
  return setCookie.find((c) => c.startsWith("bandcms_session="));
}

/** Use an emailed link's token and return the session cookie pair ("bandcms_session=…"). */
export async function signInWithLink(workspaceSlug: string, link: URL) {
  const token = link.searchParams.get("token")!;
  const confirm = await send(adminHost, `/${workspaceSlug}/sign-in/confirm`, { form: { token } });
  return sessionCookie(confirm)!.split(";")[0];
}

/** Sign in as `email` by asking for a link and using it. */
export async function signInAs(workspaceSlug: string, email: string) {
  await send(adminHost, `/${workspaceSlug}/sign-in/send`, { form: { email } });
  return signInWithLink(workspaceSlug, await latestLinkFor(email));
}
