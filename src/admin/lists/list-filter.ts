/**
 * The standard filter bar's settings, read from a list's address: a search (`q`), a Content status,
 * the list's own filters, and a sort. Only settings the list has, with values it knows, are kept,
 * so the address can be shared, refreshed and gone Back to safely. Pure: the screen and the
 * filter bar in the browser read the same.
 */

/** One choice in a filter or sort menu. */
export type FilterChoice = { value: string; label: string };

/** A list's own filter: a menu of `choices`, or a typed value matching `pattern`. */
export type ListFilterField = { name: string; label: string; choices?: readonly FilterChoice[]; pattern?: RegExp; inputMode?: "numeric" };

/** What a list's filter bar offers. The first sort is the list's usual order. */
export type ListFilterSpec = {
  search?: { label: string };
  status?: readonly FilterChoice[];
  filters?: readonly ListFilterField[];
  sorts: readonly [FilterChoice, ...FilterChoice[]];
};

/** The settings in use, by their address names (`q`, `status`, each filter's name, `sort`). Settings left at "All" or the usual sort are left out. */
export type ListFilter = Record<string, string>;

/** Where Content stands, as the Status filter offers it. "All" is no filter. */
export const CONTENT_STATUS_CHOICES = [
  { value: "live", label: "Live" },
  { value: "draft", label: "Draft" },
  { value: "changed", label: "Unpublished changes" },
  { value: "waiting", label: "Waiting for approval" },
] as const satisfies readonly FilterChoice[];

export type ContentStatusFilter = (typeof CONTENT_STATUS_CHOICES)[number]["value"];

const MAX_SEARCH = 100;

type Query = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
const chosen = (choices: readonly FilterChoice[], value: string) => choices.some((choice) => choice.value === value);

/** The settings of `spec` found in `query`, checked. */
export function readListFilter(spec: ListFilterSpec, query: Query): ListFilter {
  const found: ListFilter = {};
  const q = one(query.q).slice(0, MAX_SEARCH);
  if (spec.search && q) found.q = q;
  const status = one(query.status);
  if (spec.status && chosen(spec.status, status)) found.status = status;
  for (const field of spec.filters ?? []) {
    const value = one(query[field.name]);
    if (!value) continue;
    if (field.choices ? chosen(field.choices, value) : !field.pattern || field.pattern.test(value)) found[field.name] = value.slice(0, MAX_SEARCH);
  }
  const sort = one(query.sort);
  if (sort !== spec.sorts[0].value && chosen(spec.sorts, sort)) found.sort = sort;
  return found;
}

/** The sort in use: the one chosen, or the list's usual order. */
export function sortOf(spec: ListFilterSpec, filter: ListFilter) {
  return filter.sort ?? spec.sorts[0].value;
}

/** A filter in use, as a chip: what it says, and the settings left when it is taken away. */
export type FilterChip = { label: string; without: ListFilter };

/** A chip for each filter in use (not the sort), in the bar's order. */
export function filterChips(spec: ListFilterSpec, filter: ListFilter): FilterChip[] {
  const without = (name: string) => Object.fromEntries(Object.entries(filter).filter(([key]) => key !== name));
  const labelOf = (choices: readonly FilterChoice[] | undefined, value: string) => choices?.find((choice) => choice.value === value)?.label ?? value;
  const chips: FilterChip[] = [];
  if (filter.q) chips.push({ label: `Search: ${filter.q}`, without: without("q") });
  if (filter.status) chips.push({ label: `Status: ${labelOf(spec.status, filter.status)}`, without: without("status") });
  for (const field of spec.filters ?? []) {
    const value = filter[field.name];
    if (value) chips.push({ label: `${field.label}: ${labelOf(field.choices, value)}`, without: without(field.name) });
  }
  return chips;
}

/** Whether any filter (not just a sort) is in use, so an empty list says "No … match" rather than "No … yet". */
export function isFiltered(filter: ListFilter) {
  return Object.keys(filter).some((name) => name !== "sort");
}
