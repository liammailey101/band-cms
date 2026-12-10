import { createHash } from "node:crypto";
import type { MailingListProvider } from "../db/schema";

/**
 * The two mailing list services an Artist can connect: Mailchimp (its
 * audiences) and Kit (its forms). Each lists what can be signed up to and
 * adds one address, through the service's API with the Artist's own API key.
 * `fetch` is passed in, so tests stand in for the services.
 */

export type MailingList = { id: string; name: string };

/**
 * How a sign-up went: "refused" when the service won't take the address
 * (it looks fake, or its owner unsubscribed and must sign up through the
 * service itself); "unavailable" when the service failed or the connection
 * no longer works (a revoked key, a deleted list).
 */
export type SignUpResult = { ok: true } | { ok: false; reason: "refused" | "unavailable"; status: number | null; detail: string };

/** A service call that could not list: the key is wrong, or the service failed. */
export class ProviderError extends Error {
  constructor(
    readonly reason: "key-invalid" | "unavailable",
    readonly status: number | null,
    detail: string,
  ) {
    super(detail);
  }
}

export type Fetch = typeof fetch;

type Provider = {
  name: string;
  /** Whether a pasted key looks like this service's, before calling it. */
  keyLooksRight(key: string): boolean;
  lists(key: string, fetcher: Fetch): Promise<MailingList[]>;
  signUp(key: string, listId: string, email: string, fetcher: Fetch): Promise<SignUpResult>;
};

const TIMEOUT_MS = 10_000;

type CallResult = { status: number | null; ok: boolean; body: unknown; failure?: string };

async function call(fetcher: Fetch, url: string, init: RequestInit): Promise<CallResult> {
  try {
    const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: response.status, ok: response.ok, body };
  } catch (error) {
    return { status: null, ok: false, body: null, failure: error instanceof Error ? error.name : "error" };
  }
}

/** A service's error message for the log: its title or first error, never the request (which holds the address). */
function detailOf({ body, failure }: Pick<CallResult, "body" | "failure">) {
  if (failure) return failure;
  const b = body as { title?: unknown; errors?: unknown } | null;
  if (b && typeof b.title === "string") return b.title.slice(0, 200);
  if (b && Array.isArray(b.errors) && typeof b.errors[0] === "string") return b.errors[0].slice(0, 200);
  return "";
}

const MAILCHIMP_KEY = /^[0-9a-f]{32}-([a-z]+\d+)$/;

const mailchimp: Provider = {
  name: "Mailchimp",
  keyLooksRight: (key) => MAILCHIMP_KEY.test(key),
  async lists(key, fetcher) {
    const dc = MAILCHIMP_KEY.exec(key)?.[1];
    if (!dc) throw new ProviderError("key-invalid", null, "not a Mailchimp key");
    const result = await call(fetcher, `https://${dc}.api.mailchimp.com/3.0/lists?count=1000&fields=lists.id,lists.name`, { headers: mailchimpHeaders(key) });
    if (result.status === 401 || result.status === 403) throw new ProviderError("key-invalid", result.status, detailOf(result));
    if (!result.ok) throw new ProviderError("unavailable", result.status, detailOf(result));
    const lists = (result.body as { lists?: { id: string; name: string }[] } | null)?.lists ?? [];
    return lists.map((list) => ({ id: String(list.id), name: String(list.name) }));
  },
  async signUp(key, listId, email, fetcher) {
    const dc = MAILCHIMP_KEY.exec(key)?.[1];
    if (!dc) return { ok: false, reason: "unavailable", status: null, detail: "not a Mailchimp key" };
    const hash = createHash("md5").update(email.toLowerCase()).digest("hex");
    // "pending": Mailchimp emails the address to confirm (double opt-in); someone already on the list stays as they are.
    const result = await call(fetcher, `https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(listId)}/members/${hash}`, {
      method: "PUT",
      headers: { ...mailchimpHeaders(key), "content-type": "application/json" },
      body: JSON.stringify({ email_address: email, status_if_new: "pending" }),
    });
    if (result.ok) return { ok: true };
    const detail = detailOf(result);
    // 400: Mailchimp won't take this address (looks fake, unsubscribed or forgotten). Anything else is on the connection or Mailchimp.
    return { ok: false, reason: result.status === 400 ? "refused" : "unavailable", status: result.status, detail };
  },
};

function mailchimpHeaders(key: string) {
  return { authorization: `Basic ${Buffer.from(`bandcms:${key}`).toString("base64")}`, accept: "application/json" };
}

const kitHeaders = (key: string) => ({ "x-kit-api-key": key, accept: "application/json", "content-type": "application/json" });

const kit: Provider = {
  name: "Kit",
  keyLooksRight: (key) => /^[A-Za-z0-9_-]{16,200}$/.test(key),
  async lists(key, fetcher) {
    const result = await call(fetcher, "https://api.kit.com/v4/forms?per_page=1000", { headers: kitHeaders(key) });
    if (result.status === 401 || result.status === 403) throw new ProviderError("key-invalid", result.status, detailOf(result));
    if (!result.ok) throw new ProviderError("unavailable", result.status, detailOf(result));
    const forms = (result.body as { forms?: { id: number | string; name: string }[] } | null)?.forms ?? [];
    return forms.map((form) => ({ id: String(form.id), name: String(form.name) }));
  },
  async signUp(key, listId, email, fetcher) {
    // Kit adds to a form only someone who is already a subscriber: create (or find) them first. The form's own settings decide on confirming by email.
    const created = await call(fetcher, "https://api.kit.com/v4/subscribers", { method: "POST", headers: kitHeaders(key), body: JSON.stringify({ email_address: email }) });
    const failed = (result: CallResult): SignUpResult => ({
      ok: false,
      // 422 on creating: Kit won't take the address.
      reason: result.status === 422 ? "refused" : "unavailable",
      status: result.status,
      detail: detailOf(result),
    });
    if (!created.ok) return failed(created);
    const added = await call(fetcher, `https://api.kit.com/v4/forms/${encodeURIComponent(listId)}/subscribers`, {
      method: "POST",
      headers: kitHeaders(key),
      body: JSON.stringify({ email_address: email }),
    });
    // 422 here is the form (archived or deleted), not the address.
    if (!added.ok) return { ok: false, reason: "unavailable", status: added.status, detail: detailOf(added) };
    return { ok: true };
  },
};

export const PROVIDERS: Record<MailingListProvider, Provider> = { mailchimp, kit };
