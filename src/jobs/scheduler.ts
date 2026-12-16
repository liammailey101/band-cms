import { timingSafeEqual } from "node:crypto";

/** Whether a request carries the scheduler's secret (`Authorization: Bearer <CRON_SECRET>`, as Vercel Cron sends). Never true without CRON_SECRET. */
export function fromScheduler(request: Request) {
  return carriesSecret(request, process.env.CRON_SECRET);
}

/** Whether a request carries `Authorization: Bearer <secret>`, compared in constant time. Never true without a secret. */
export function carriesSecret(request: Request, secret: string | undefined) {
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
