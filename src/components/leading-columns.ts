/**
 * The "leading" arrangement of news boxes (#84, as on the old Undertones home
 * page): up to `most` of the newest posts in `columns` columns. Each post with
 * a cover gets a column of its own, on the left; posts without one stack in
 * the remaining columns, in order. Of every way to do that with 3, 4 or more
 * posts, it keeps the one whose columns come out most even in height while
 * showing the most posts, judged by estimating each box's height from how
 * long its title and summary are.
 */

export type Box = { hasCover: boolean; title: string; summary: string };

/** Rough height of a box in pixels: its title and summary wrapped at a typical box width, plus the cover. */
function boxHeight(box: Box) {
  const lines = (text: string, perLine: number) => Math.max(1, Math.ceil(text.length / perLine));
  return 66 + lines(box.title, 40) * 28 + (box.hasCover ? 236 : 0) + (box.summary ? lines(box.summary, 50) * 20 : 0);
}

/** Every way to cut `items` (in order) into `parts` non-empty runs. */
function splits<T>(items: T[], parts: number): T[][][] {
  if (parts === 1) return [[items]];
  const found: T[][][] = [];
  for (let first = 1; first <= items.length - parts + 1; first++) {
    for (const rest of splits(items.slice(first), parts - 1)) found.push([items.slice(0, first), ...rest]);
  }
  return found;
}

/**
 * `tooTall`: a row estimated taller than this many pixels, showing more than
 * one post a column, counts as too tall (520 on the old home page, 620 on its
 * news page, which had the room).
 */
export function leadingColumns<T extends Box>(posts: T[], columns = 3, most = 5, tooTall = 520): T[][] {
  const newest = posts.slice(0, Math.max(columns, most));
  const withCoversFirst = (some: T[]) => [...some.filter((p) => p.hasCover), ...some.filter((p) => !p.hasCover)];
  if (newest.length <= columns) return withCoversFirst(newest).map((post) => [post]);

  let best: { columns: T[][]; score: number } | null = null;
  for (let shown = columns; shown <= newest.length; shown++) {
    const some = newest.slice(0, shown);
    const covered = some.filter((p) => p.hasCover);
    const plain = some.filter((p) => !p.hasCover);
    const plainColumns = columns - covered.length;
    if (plainColumns < 0 || (plain.length > 0 && plainColumns === 0) || plain.length < plainColumns) continue;
    for (const runs of plainColumns === 0 ? [[]] : splits(plain, plainColumns)) {
      const arranged = [...covered.map((post) => [post]), ...runs];
      const heights = arranged.map((column) => column.reduce((sum, post) => sum + boxHeight(post), 0));
      const row = Math.max(...heights);
      const emptySpace = heights.reduce((sum, h) => sum + (row - h), 0) / heights.length;
      const score = emptySpace - 45 * shown + (row > tooTall && shown > columns ? 10_000 : 0);
      if (!best || score < best.score) best = { columns: arranged, score };
    }
  }
  return best?.columns ?? withCoversFirst(newest.slice(0, columns)).map((post) => [post]);
}
