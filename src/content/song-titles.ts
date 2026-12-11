/**
 * How a Release's track finds its Song (CONTEXT.md: Song): by title, ignoring
 * case, punctuation and version notes in brackets at the end, so
 * "Teenage Kicks (Live at the Ulster Hall)" and "teenage kicks" both find the
 * Song "Teenage Kicks". A title that is only a bracketed note, such as
 * "(Intro)", keeps it. A title with no letters or digits matches nothing (null).
 */
export function songKey(title: string): string | null {
  const plain = (text: string) =>
    text
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const withoutNotes = plain(title.replace(/(?:\s*[([][^()[\]]*[)\]])+\s*$/, ""));
  return withoutNotes || plain(title) || null;
}
