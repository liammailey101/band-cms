import { CONTENT_TYPE_NAMES } from "../content/content-type-names";
import type { ContentType } from "../db/schema";

/**
 * A Site's redirects (CONTEXT.md: Redirect): old addresses Designers list,
 * one a line as "old address | where it goes", sent on permanently (308)
 * when nothing else on the Site answers there. The old address may name
 * parts: `{name}` stands for one part, a final `*` for the rest (one part or
 * more), and the new address can use them. The new address is a path on the
 * Site, an https address, or a Content type's name, such as `news`, meaning
 * the item whose URL name is the old address's `{slug}`, at its address now.
 */

export type RedirectRule = {
  /** The old address's parts: fixed text, `{name}`, or a final `*`. */
  from: string[];
  to: { kind: "path" | "url"; target: string } | { kind: "item"; contentType: ContentType };
};

export type RedirectMatch = { to: string } | { item: { contentType: ContentType; slug: string } };

export const MAX_REDIRECTS = 1000;
export const MAX_REDIRECTS_LENGTH = 100_000;

const PLACEHOLDER = /^\{([a-z][a-z0-9]*)\}$/;
// Old addresses come from other systems: allow capitals, underscores, dots and the like, but no spaces, query or fragment.
const OLD_PART = /^[^\s?#|{}*\\]+$/;
const NEW_PART = /^[^\s?#|\\]+$/;

/** Read the Site's redirects, or say which line is wrong and why. */
export function parseRedirects(
  text: string,
): { ok: true; rules: RedirectRule[] } | { ok: false; line: number; problem: string; code: "redirect-invalid" | "redirects-too-long" } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const rules: RedirectRule[] = [];
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const refuse = (problem: string) => ({ ok: false as const, line: i + 1, problem, code: "redirect-invalid" as const });
    const [fromText, toText, extra] = line.split("|").map((part) => part.trim());
    if (extra !== undefined || !toText) return refuse("Write the old address, then |, then where it goes.");
    if (!fromText.startsWith("/") || fromText.startsWith("//")) return refuse("The old address must start with /.");
    // Sites match decoded parts, so an old address pasted percent-encoded is read as the address it names.
    const from = fromText.split("/").filter(Boolean).map(decodePart);
    if (from.includes(null)) return refuse("The old address has a % that isn't part of an encoded character.");
    const names = new Set<string>();
    for (const [at, part] of (from as string[]).entries()) {
      const placeholder = PLACEHOLDER.exec(part);
      if (placeholder) names.add(placeholder[1]);
      else if (part === "*") {
        if (at !== from.length - 1) return refuse("* can only end the old address.");
      } else if (!OLD_PART.test(part)) return refuse(`The old address has a part it can't use: ${part}`);
    }
    const to = targetOf(toText, names, from.at(-1) === "*");
    if (typeof to === "string") return refuse(to);
    const rule = { from: from as string[], to };
    // Going to an address that this or an earlier redirect sends on would loop, or chain: send it straight on instead.
    const lands = to.kind === "path" ? to.target.split("/").filter(Boolean).map((part) => (PLACEHOLDER.test(part) || part === "*" ? "x" : part)) : null;
    if (lands && [...rules, rule].some((r) => r.to.kind !== "item" && matchParts(r.from, lands))) {
      return refuse("It goes to an address a redirect sends on: send it straight to where that goes.");
    }
    rules.push(rule);
  }
  if (rules.length > MAX_REDIRECTS) return { ok: false, line: lines.length, problem: `Keep to ${MAX_REDIRECTS} redirects.`, code: "redirects-too-long" };
  return { ok: true, rules };
}

/** Where a redirect goes, or what is wrong with it. */
function targetOf(text: string, names: Set<string>, rest: boolean): RedirectRule["to"] | string {
  const type = CONTENT_TYPE_NAMES.find((t) => t === text);
  if (type) return names.has("slug") ? { kind: "item", contentType: type } : `To go to a ${type} item, the old address needs a {slug} part.`;
  if (/^https:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      if (url.username || url.password || !url.hostname.includes(".")) return "That web address can't be used.";
      return { kind: "url", target: url.href };
    } catch {
      return "That web address can't be used.";
    }
  }
  if (!text.startsWith("/") || text.startsWith("//")) return "Where it goes must be an address on the Site (starting with /), an https address, or a Content type such as news.";
  for (const part of text.split("/").filter(Boolean)) {
    const placeholder = PLACEHOLDER.exec(part);
    if (placeholder && !names.has(placeholder[1])) return `{${placeholder[1]}} isn't a part of the old address.`;
    if (part === "*" && !rest) return "* can only be used when the old address ends with *.";
    if (!placeholder && part !== "*" && !NEW_PART.test(part)) return `Where it goes has a part it can't use: ${part}`;
  }
  return { kind: "path", target: text };
}

/**
 * Every redirect that answers at this path, in the order listed, with its
 * parts filled in. The first that leads somewhere wins: one naming a Content
 * item leads nowhere when no live item has that URL name, so the next is tried.
 */
export function matchRedirects(rules: readonly RedirectRule[], path: string): RedirectMatch[] {
  const parts = path.split("/").filter(Boolean);
  return rules.flatMap((rule): RedirectMatch[] => {
    const found = matchParts(rule.from, parts);
    if (!found) return [];
    if (rule.to.kind === "item") return [{ item: { contentType: rule.to.contentType, slug: found.names.slug } }];
    if (rule.to.kind === "url") return [{ to: rule.to.target }];
    // Every part is encoded again, so nothing a visitor puts in one (a slash, a backslash) can make it another website's address.
    const target = rule.to.target
      .split("/")
      .filter(Boolean)
      .map((part) => {
        const placeholder = PLACEHOLDER.exec(part);
        if (placeholder) return encodeURIComponent(found.names[placeholder[1]]);
        return part === "*" ? found.rest.map(encodeURIComponent).join("/") : encodeURIComponent(decodePart(part) ?? part);
      })
      .join("/");
    return [{ to: `/${target}` }];
  });
}

function matchParts(from: readonly string[], parts: readonly string[]) {
  const rest = from.at(-1) === "*";
  const fixed = rest ? from.slice(0, -1) : from;
  if (rest ? parts.length <= fixed.length : parts.length !== fixed.length) return null;
  const names: Record<string, string> = {};
  for (const [i, want] of fixed.entries()) {
    const placeholder = PLACEHOLDER.exec(want);
    if (placeholder) names[placeholder[1]] = parts[i];
    else if (want !== parts[i]) return null;
  }
  return { names, rest: parts.slice(fixed.length) };
}

function decodePart(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}
