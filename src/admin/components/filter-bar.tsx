import Link from "next/link";
import { X } from "lucide-react";
import { filterChips, sortOf, type ListFilter, type ListFilterSpec } from "@/admin/lists/list-filter";
import { adminPath } from "@/admin/paths";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { NativeSelect, NativeSelectOption } from "@/admin/ui/native-select";
import { FilterBarForm } from "./filter-bar-form";
import { FilterFold } from "./filter-fold";
import { WithoutScriptButton } from "./progressive-forms";

type Props = {
  /** The Workspace whose admin the list is in; null in the Platform admin, where `path` is the whole address. */
  workspace: string | null;
  /** The list's address inside the Workspace, such as `/artists/<id>/gigs`. */
  path: string;
  /** The list's name, for its fields' ids. */
  id: string;
  spec: ListFilterSpec;
  filter: ListFilter;
  /** How many items match, announced to screen readers as it changes. */
  total: number;
  /** What the list holds, one and many: ["Gig", "Gigs"]. */
  noun: readonly [string, string];
  /** Other address settings to keep when filtering, such as a second list's page on the same screen. */
  keep?: Record<string, string | undefined>;
};

const chipClass =
  "inline-flex items-center gap-1 rounded-full border bg-card px-3 py-1 text-sm font-medium hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 outline-none";

/**
 * The standard filter bar over every admin list: search, Status, the list's own filters and Sort,
 * then a chip for each filter in use (each takes that filter away) and "Clear all". Every setting
 * lives in the address. How many match is announced politely as it changes.
 */
export function FilterBar({ workspace, path, id, spec, filter, total, noun, keep = {} }: Props) {
  const action = workspace === null ? path : adminPath(workspace, path);
  const kept = Object.entries(keep).filter((entry): entry is [string, string] => !!entry[1]);
  const hrefOf = (settings: ListFilter) => {
    const search = new URLSearchParams([...kept, ...Object.entries(settings)]);
    return search.size > 0 ? `${action}?${search}` : action;
  };
  const chips = filterChips(spec, filter);
  const counted = `${total.toLocaleString("en-GB")} ${total === 1 ? noun[0] : noun[1]}`;

  return (
    <div className="mb-6 grid gap-3">
      <FilterBarForm action={action} label={`Filter ${noun[1]}`} usualSort={spec.sorts[0].value} shown={new URLSearchParams([...kept, ...Object.entries(filter)]).toString()} className="flex flex-wrap items-end gap-3">
        {kept.map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {spec.search ? (
          <div className="grid gap-2">
            <Label htmlFor={`${id}-q`}>{spec.search.label}</Label>
            <Input id={`${id}-q`} name="q" type="search" maxLength={100} defaultValue={filter.q ?? ""} className="w-64 max-w-full" />
          </div>
        ) : null}
        <FilterFold inUse={chips.length - (filter.q ? 1 : 0)} folds={!!spec.status || (spec.filters ?? []).length > 0 || spec.sorts.length > 1}>
        {spec.status ? (
          <div className="grid gap-2">
            <Label htmlFor={`${id}-status`}>Status</Label>
            <NativeSelect id={`${id}-status`} name="status" defaultValue={filter.status ?? ""}>
              <NativeSelectOption value="">All</NativeSelectOption>
              {spec.status.map((choice) => (
                <NativeSelectOption key={choice.value} value={choice.value}>
                  {choice.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        ) : null}
        {(spec.filters ?? []).map((field) => (
          <div key={field.name} className="grid gap-2">
            <Label htmlFor={`${id}-${field.name}`}>{field.label}</Label>
            {field.choices ? (
              <NativeSelect id={`${id}-${field.name}`} name={field.name} defaultValue={filter[field.name] ?? ""}>
                <NativeSelectOption value="">All</NativeSelectOption>
                {field.choices.map((choice) => (
                  <NativeSelectOption key={choice.value} value={choice.value}>
                    {choice.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : (
              <Input
                id={`${id}-${field.name}`}
                name={field.name}
                inputMode={field.inputMode}
                maxLength={field.inputMode === "numeric" ? 4 : 100}
                defaultValue={filter[field.name] ?? ""}
                className={field.inputMode === "numeric" ? "w-24" : "w-48"}
              />
            )}
          </div>
        ))}
        {spec.sorts.length > 1 ? (
          <div className="grid gap-2">
            <Label htmlFor={`${id}-sort`}>Sort</Label>
            <NativeSelect id={`${id}-sort`} name="sort" defaultValue={sortOf(spec, filter)}>
              {spec.sorts.map((choice) => (
                <NativeSelectOption key={choice.value} value={choice.value}>
                  {choice.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        ) : null}
        </FilterFold>
        <WithoutScriptButton type="submit" variant="secondary">
          Apply
        </WithoutScriptButton>
      </FilterBarForm>
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-sm text-muted-foreground">
          {chips.length > 0 ? `${counted} match` : counted}
        </p>
        {chips.length > 0 ? (
          <>
            <ul aria-label="Filters in use" className="flex flex-wrap gap-2">
              {chips.map((chip) => (
                <li key={chip.label}>
                  <Link href={hrefOf(chip.without)} aria-label={`${chip.label}, remove this filter`} className={chipClass}>
                    {chip.label}
                    <X aria-hidden="true" className="size-3.5" />
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={hrefOf(filter.sort ? { sort: filter.sort } : {})} className="text-sm font-medium underline underline-offset-4">
              Clear all
            </Link>
          </>
        ) : null}
      </div>
    </div>
  );
}
