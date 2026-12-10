import { timingSafeEqual } from "node:crypto";

/** Whether a request carries the scheduler's secret (`Authorization: Bearer <CRON_SECRET>`, as Vercel Cron sends). Never true without CRON_SECRET. */
export function fromScheduler(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
