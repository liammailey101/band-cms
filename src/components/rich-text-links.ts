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

/** A piece of text with its bold and italic words marked. */
export type EmphasisRun = { text: string; bold?: true; italic?: true };

/** **Bold words**, or _italic words_ (not inside a word, so snake_case stays as typed); neither starts or ends with a space. */
const EMPHASIS = /\*\*(?=\S)([\s\S]*?\S)\*\*|(?<![\p{L}\p{N}_])_(?=[^\s_])([\s\S]*?[^\s_])_(?![\p{L}\p{N}_])/u;

/** Text as runs of plain, bold and italic words (marks may sit inside each other: **_both_**). "\\*" and "\\_" are a plain "*" and "_". */
export function emphasisRuns(text: string): EmphasisRun[] {
  return markedRuns(text.replace(ESCAPED, (_, mark: string) => HELD[mark]), {}).map((run) => ({ ...run, text: run.text.replace(/[\uE000\uE001]/g, (held) => (held === HELD["*"] ? "*" : "_")) }));
}

const ESCAPED = /\\([*_])/g;
/** Escaped marks are held as private-use characters while the marks are read. */
const HELD: Record<string, string> = { "*": "\uE000", _: "\uE001" };

function markedRuns(text: string, marks: Omit<EmphasisRun, "text">): EmphasisRun[] {
  const runs: EmphasisRun[] = [];
  let rest = text;
  while (rest) {
    const match = EMPHASIS.exec(rest);
    if (!match) break;
    if (match.index > 0) runs.push({ text: rest.slice(0, match.index), ...marks });
    runs.push(...markedRuns(match[1] ?? match[2], match[1] !== undefined ? { ...marks, bold: true } : { ...marks, italic: true }));
    rest = rest.slice(match.index + match[0].length);
  }
  if (rest) runs.push({ text: rest, ...marks });
  return runs;
}

/** Plain words written so they read back as written: "*" and "_" are escaped only when they would otherwise read as bold or italic, or as an escape. */
export function plainWords(text: string): string {
  const runs = emphasisRuns(text);
  const asWritten = runs.length === 0 || (runs.length === 1 && !runs[0].bold && !runs[0].italic && runs[0].text === text);
  return asWritten ? text : text.replace(/[*_]/g, "\\$&");
}

/** A block's text as it reads, with links' addresses and bold and italic marks left out: for summaries and search. */
export function readableText(text: string): string {
  return emphasisRuns(text.replace(LINK, "$1"))
    .map((run) => run.text)
    .join("");
}

export const RICH_TEXT_HINT =
  "Leave a blank line between paragraphs. Start a line with # for a main heading, ## for a smaller one, - for a list item, 1. for a numbered one, > for a quote. Write **bold** and _italic_. Link words as [the words](https://example.com) or [the words](/tour).";
