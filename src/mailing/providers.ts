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
 * How a sign-up went: "refused" when the service won't take the address (it
 * looks fake); "unsubscribed" when its owner left the list before, so only
 * the service's own sign-up can bring them back; "unavailable" when the
 * service failed or the connection or list is set up so nobody can join (a
 * revoked key, a deleted list, a required field we don't send).
 */
export type SignUpResult = { ok: true } | { ok: false; reason: "refused" | "unsubscribed" | "unavailable"; status: number | null; detail: string };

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
  /** What the service calls a list, as Staff pick one: "audience", "form". */
  listNoun: string;
  /** For Staff: how sign-ups are confirmed. */
  confirmHint: string;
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
  listNoun: "audience",
  confirmHint: "New sign-ups get an email from Mailchimp asking them to confirm.",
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
    const member = result.body as { status?: unknown; title?: unknown; detail?: unknown } | null;
    if (result.ok) {
      // Mailchimp leaves someone who unsubscribed (or bounced) as they are: they haven't joined.
      if (member?.status === "unsubscribed" || member?.status === "cleaned") return { ok: false, reason: "unsubscribed", status: result.status, detail: `member ${member.status}` };
      return { ok: true };
    }
    const detail = detailOf(result);
    if (result.status === 400) {
      const why = `${member?.title ?? ""} ${member?.detail ?? ""}`;
      if (/compliance|forgotten|permanently deleted/i.test(why)) return { ok: false, reason: "unsubscribed", status: 400, detail };
      // A required field the form doesn't send (such as a first name): nobody can join until Staff change the audience.
      if (/merge field|required/i.test(why)) return { ok: false, reason: "unavailable", status: 400, detail: `${detail}: ${String(member?.detail ?? "").slice(0, 200)}` };
      return { ok: false, reason: "refused", status: 400, detail };
    }
    return { ok: false, reason: "unavailable", status: result.status, detail };
  },
};

function mailchimpHeaders(key: string) {
  return { authorization: `Basic ${Buffer.from(`bandcms:${key}`).toString("base64")}`, accept: "application/json" };
}

const kitHeaders = (key: string) => ({ "x-kit-api-key": key, accept: "application/json", "content-type": "application/json" });

const kit: Provider = {
  name: "Kit",
  listNoun: "form",
  confirmHint: "Sign-ups are added to this form, and get its confirmation email if it uses double opt-in (in Kit: the form's Incentive settings).",
  keyLooksRight: (key) => /^[A-Za-z0-9_-]{16,200}$/.test(key),
  async lists(key, fetcher) {
    const result = await call(fetcher, "https://api.kit.com/v4/forms?per_page=1000", { headers: kitHeaders(key) });
    if (result.status === 401 || result.status === 403) throw new ProviderError("key-invalid", result.status, detailOf(result));
    if (!result.ok) throw new ProviderError("unavailable", result.status, detailOf(result));
    const forms = (result.body as { forms?: { id: number | string; name: string }[] } | null)?.forms ?? [];
    return forms.map((form) => ({ id: String(form.id), name: String(form.name) }));
  },
  async signUp(key, listId, email, fetcher) {
    // Kit adds to a form only someone who is already a subscriber: create them first, inactive until they confirm through
    // the form's double opt-in email. Someone already in the account keeps their state (Kit's create only updates names).
    const created = await call(fetcher, "https://api.kit.com/v4/subscribers", {
      method: "POST",
      headers: kitHeaders(key),
      body: JSON.stringify({ email_address: email, state: "inactive" }),
    });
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
    if (!added.ok) return { ok: false, reason: "unavailable", status: added.status, detail: `adding to form: ${detailOf(added)}` };
    return { ok: true };
  },
};

export const PROVIDERS: Record<MailingListProvider, Provider> = { mailchimp, kit };
