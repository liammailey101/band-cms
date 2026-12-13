/**
 * Who sent a request, as the hosting's proxy says: its own X-Real-IP, else the last X-Forwarded-For
 * entry (the one the nearest proxy added; earlier entries come from the sender and can be made up).
 * Behind a proxy that doesn't set X-Real-IP itself, a sender could set it: Vercel does set it.
 */
export function clientIp(headers: Pick<Headers, "get">) {
  return headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}
