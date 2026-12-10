import type { ComponentContext } from "./definition";

/**
 * The page a form should come back to, as the visitor saw it (page number
 * and filters), without the query values an earlier answer added.
 */
export function formReturnPath(context: Pick<ComponentContext, "query" | "pageNumber" | "basePath">, drop: string[]) {
  const query = new URLSearchParams(context.query);
  for (const name of drop) query.delete(name);
  const page = context.pageNumber > 1 ? `${context.basePath === "/" ? "" : context.basePath}/page/${context.pageNumber}` : context.basePath;
  const rest = query.toString();
  return page + (rest ? `?${rest}` : "");
}
