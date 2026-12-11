/**
 * How a Release's track finds its Song (CONTEXT.md: Song): by title, ignoring
 * case, punctuation and a version note in brackets at the end, so
 * "Teenage Kicks (Live at the Ulster Hall)" and "teenage kicks" both find the
 * Song "Teenage Kicks".
 */
export function songKey(title: string) {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s*[([][^()[\]]*[)\]]\s*$/, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
