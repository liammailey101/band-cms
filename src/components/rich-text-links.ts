/**
 * Links inside rich text (issue #79), typed as `[the words](address)`, as in
 * Markdown. Stored that way in a block's text and turned into links only when
 * shown, so text is never read as markup. Addresses may be web addresses
 * (http or https), mailto: addresses, or addresses on the Site ("/tour",
 * "#lyrics"); anything else (javascript: included) is refused when saved.
 */

/** A piece of a block's text: plain words, or words linking somewhere. */
export type InlineRun = { text: string; href?: string };

/** Also written in SQL in src/content/site-search.ts (richText): keep them in step. */
const LINK = /\[([^\]\n]+)\]\(([^()\s]+)\)/g;
const MAX_ADDRESS = 2000;

/** Whether an address may be linked from rich text. */
export function isRichTextHref(href: string): boolean {
  if (href.length > MAX_ADDRESS) return false;
  if (/^\/(?!\/)[^\s\\]*$/.test(href) || /^#[\w-]+$/.test(href)) return true;
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(href)) return true;
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    const url = new URL(href);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** A block's text as runs of plain words and linked words. A link to a refused address stays as typed. */
export function inlineRuns(text: string): InlineRun[] {
  const runs: InlineRun[] = [];
  let at = 0;
  for (const match of text.matchAll(LINK)) {
    const [whole, words, href] = match;
    if (!isRichTextHref(href)) continue;
    if (match.index > at) runs.push({ text: text.slice(at, match.index) });
    runs.push({ text: words, href });
    at = match.index + whole.length;
  }
  if (at < text.length) runs.push({ text: text.slice(at) });
  return runs;
}

/** The addresses in a block's text that may not be linked: nothing is saved while there are any. */
export function refusedHrefs(text: string): string[] {
  return [...text.matchAll(LINK)].map((m) => m[2]).filter((href) => !isRichTextHref(href));
}

/** A block's text as it reads, with links' addresses left out: for summaries and search. */
export function readableText(text: string): string {
  return text.replace(LINK, "$1");
}

export const RICH_TEXT_HINT =
  "Leave a blank line between paragraphs. Start a line with # for a main heading, ## for a smaller one. Link words as [the words](https://example.com) or [the words](/tour).";
