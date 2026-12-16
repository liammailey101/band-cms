import { PageLayoutSettings } from "@/admin/components/page-layout-settings";
import { pageLayouts } from "@/wireframes/page-layouts";
import type { Metadata } from "next";
import Link from "next/link";
import { EllipsisIcon, GripVerticalIcon, PlusIcon } from "lucide-react";
import { componentIcon, componentSummary } from "@/admin/components/component-cards";
import { SortableComponents } from "@/admin/components/sortable-components";
import { Disclosure } from "@/admin/shell/disclosure";
import { cn } from "@/admin/ui/utils";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { PageStatusBadge } from "@/admin/components/page-status-badge";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { NativeSelect, NativeSelectOption } from "@/admin/ui/native-select";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { componentRegistry } from "@/components/registry";
import { settingsToForm } from "@/components/settings";
import { getDb } from "@/db/client";
import { CONTENT_TYPES } from "@/admin/content-types";
import { contentPickerOptions } from "@/admin/content-options";
import { mediaPickerOptions } from "@/admin/media-options";
import { mediaIdsOf } from "@/components/registry";
import { editablePage, pagesNeedingAttention, placedComponents } from "@/page-builder/page-builder";
import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import { HomeTakeoverSettings } from "@/admin/components/home-takeover-settings";
import { siteHasPlus } from "@/billing/plan";
import { bookedTakeovers } from "@/sites/home-takeover";
import { contentsBySlot, pageTree } from "@/components/page-tree";
import type { ComponentDefinition } from "@/components/definition";

/** The form adding a Component, at the end of the Page or of one slot of a layout Component. */
function AddComponentForm({
  action,
  id,
  label,
  types,
  into,
}: {
  action: string;
  id: string;
  label: string;
  types: ComponentDefinition[];
  into?: { parent: string; slot: number };
}) {
  if (types.length === 0) return null;
  return (
    <form method="post" action={action} className="flex flex-wrap items-end gap-3">
      {into ? (
        <>
          <input type="hidden" name="parent" value={into.parent} />
          <input type="hidden" name="slot" value={into.slot} />
        </>
      ) : null}
      <div className="grid gap-2">
        <Label htmlFor={id}>{label}</Label>
        <NativeSelect id={id} name="type">
          {types.map((definition) => (
            <NativeSelectOption key={definition.type} value={definition.type}>
              {`${definition.name}: ${definition.description}`}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <Button type="submit" variant={into ? "secondary" : "default"}>
        Add
        <span className="sr-only">{` to ${into ? "this place" : "the Page"}`}</span>
      </Button>
    </form>
  );
}

/** The dashed "Add a Component" button, opening the form to choose one. */
function AddComponent(props: Parameters<typeof AddComponentForm>[0]) {
  if (props.types.length === 0) return null;
  return (
    <Disclosure
      className={cn(
        "flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-input font-medium text-muted-foreground hover:border-primary hover:text-primary",
        props.into ? "h-10 text-sm" : "h-12",
      )}
      panelClassName="mt-2 rounded-lg border bg-card p-4"
      label={
        <>
          <PlusIcon aria-hidden="true" className="size-4" />
          {props.label}
        </>
      }
    >
      <AddComponentForm {...props} label="Component" />
    </Disclosure>
  );
}

const tabClass = "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground aria-[current]:bg-muted aria-[current]:text-foreground";

type Props = {
  params: Promise<{ workspace: string; page: string }>;
  searchParams: Promise<{
    error?: string;
    field?: string;
    problems?: string;
    component?: string;
    published?: string;
    discarded?: string;
    removed?: string;
    saved?: string;
    tab?: string;
    takeover?: string;
    layout?: string;
  }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit Page", await searchParams) };
}

const NOTICES = {
  published: "Published. Visitors now see this version.",
  discarded: "Unpublished changes discarded.",
  removed: "Component removed. Publish to update the live Page.",
} as const;

/**
 * The Page builder: a Page's settings and its stack of Components, all saved
 * to the Draft until published. Every Component's settings form is built from
 * its definition in the Component library.
 */
export default async function PageBuilder({ params, searchParams }: Props) {
  const { workspace: slug, page: pageId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const page = await editablePage(getDb(), staff, pageId).catch(notFoundOnRefusal);
  const { draft } = page;
  const [media, content, attention, plus, takeovers, layouts] = await Promise.all([
    mediaPickerOptions(getDb(), staff, slug, page.site.artistId, mediaIdsOf(draft)),
    contentPickerOptions(getDb(), staff, page.site.artistId),
    pagesNeedingAttention(getDb(), staff, page.site.id, [page.id]),
    siteHasPlus(getDb(), page.site.id),
    bookedTakeovers(getDb(), page.site.id, new Date()),
    pageLayouts(getDb(), staff, page.id),
  ]);
  const problems = problemsFromQuery(query);
  const errorOnComponent = query.component && draft.components.some((c) => c.id === query.component) ? query.component : null;
  // Problems belong to the selected Component's settings form, or else to the Page settings form.
  const fieldPrefix = errorOnComponent ? `c-${errorOnComponent}` : "page";
  const summarised = problems.map((p) => (p.field ? { ...p, id: `${fieldPrefix}-${p.field}` } : p));
  const errorOn = (name: string) => (errorOnComponent ? null : (problems.find((p) => p.field === name)?.message ?? null));
  const notice = (Object.keys(NOTICES) as (keyof typeof NOTICES)[]).find((key) => query[key]);
  const base = adminPath(slug, `/pages/${page.id}`);
  const status = !page.isPublished ? "unpublished" : page.hasDraft ? "changed" : "published";
  const tree = pageTree(placedComponents(draft), componentRegistry);
  const offered = componentRegistry.offeredOn(page.detailOf);
  const present = new Set(draft.components.map((c) => c.type));
  const offeredAtTop = offered.filter((d) => !d.frame || (page.isFrame && !present.has(d.type)));

  /** Where each Component shows, such as "2.1.3", and how many places it has among those beside it. */
  const places = new Map<number, { number: string; position: number; siblings: number; slotCount: number }>();
  const slotCountOf = (index: number) => {
    const definition = componentRegistry.get(draft.components[index].type);
    if (!definition?.container) return 0;
    const parsed = definition.schema.safeParse(draft.components[index].props);
    return definition.container.slots(parsed.success ? parsed.data : definition.defaults);
  };
  const number = (items: number[], prefix: string) =>
    items.forEach((i, j) => {
      const slotCount = slotCountOf(i);
      places.set(i, { number: `${prefix}${j + 1}`, position: j, siblings: items.length, slotCount });
      if (slotCount > 0) contentsBySlot(tree, i, slotCount).forEach((inside, slot) => number(inside, slotCount > 1 ? `${prefix}${j + 1}.${slot + 1}.` : `${prefix}${j + 1}.`));
    });
  number(tree.roots, "");

  const selectedIndex = draft.components.findIndex((c) => c.id === (errorOnComponent ?? query.component));
  const selected = selectedIndex >= 0 ? draft.components[selectedIndex] : null;
  const tab = selected && query.tab !== "page" ? "component" : "page";
  const labelOf = (index: number) => `${places.get(index)?.number ?? "?"}. ${componentRegistry.get(draft.components[index].type)?.name ?? draft.components[index].type}`;
  const selectHref = (id: string) => `${base}?component=${encodeURIComponent(id)}#settings-title`;

  /**
   * One Component's card in the list: its handle, icon, name and summary, and
   * its More actions menu; a layout Component lists what is in each of its
   * slots below. `level` is its name's heading level.
   */
  function renderCard(index: number, level: 3 | 5 | 6): React.ReactNode {
    const placed = draft.components[index];
    const definition = componentRegistry.get(placed.type);
    const place = places.get(index)!;
    const label = labelOf(index);
    const componentBase = `${base}/components/${placed.id}`;
    const container = definition?.container;
    const fixed = definition?.frame === "fixed";
    const isSelected = selected?.id === placed.id;
    const Icon = componentIcon(placed.type);
    // Headings nest: card names, then each slot's name, then the cards in it (h6 is as deep as HTML goes).
    const Name = `h${level}` as "h3" | "h5" | "h6";
    const Slot = `h${Math.min(level + 1, 6)}` as "h4" | "h6";
    const inner = Math.min(level + 2, 6) as 5 | 6;
    const offeredInside = container
      ? offered.filter((d) => !d.frame && (!d.container || (container.holdsLayouts && !d.container.holdsLayouts)))
      : [];
    return (
      <li key={placed.id} id={`c-${placed.id}`} tabIndex={-1} data-move={`${componentBase}/move`} className="grid gap-3 data-[dragging]:opacity-60">
        <div
          className={cn(
            "flex items-center gap-3 rounded-lg border bg-card p-3",
            isSelected && "border-primary ring-[3px] ring-primary/14",
          )}
        >
          <span data-drag-handle className="cursor-grab text-muted-foreground active:cursor-grabbing">
            <GripVerticalIcon aria-hidden="true" className="size-4" />
          </span>
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-md", isSelected ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground")}>
            <Icon aria-hidden="true" className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <Name className="text-sm font-semibold">
              <Link href={selectHref(placed.id)} aria-current={isSelected ? "true" : undefined} className="underline-offset-4 hover:underline">
                {label}
              </Link>
            </Name>
            <p className="truncate text-sm text-muted-foreground">
              {fixed ? "Each Page's own Components show here." : definition ? componentSummary(definition, placed.props) : "No longer in the library: not shown on the Site."}
            </p>
          </div>
          <Disclosure
            className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
            panelClassName="absolute top-10 right-0 z-30 grid w-48 gap-0.5 rounded-lg border bg-popover p-1 shadow-popover"
            label={
              <>
                <EllipsisIcon aria-hidden="true" className="size-[18px]" />
                <span className="sr-only">{`More actions: ${label}`}</span>
              </>
            }
          >
            {(["up", "down"] as const).map((direction) => (
              <form key={direction} method="post" action={`${componentBase}/move`}>
                <input type="hidden" name="direction" value={direction} />
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  disabled={direction === "up" ? place.position === 0 : place.position === place.siblings - 1}
                >
                  {direction === "up" ? "Move up" : "Move down"}
                  <span className="sr-only">{`: ${label}`}</span>
                </Button>
              </form>
            ))}
            {fixed ? null : (
              <form method="post" action={`${componentBase}/remove`}>
                <Button type="submit" variant="destructive-outline" size="sm" className="w-full justify-start">
                  Remove
                  <span className="sr-only">{`: ${label}${container ? " and everything in it" : ""}`}</span>
                </Button>
              </form>
            )}
          </Disclosure>
        </div>
        {container && !fixed
          ? contentsBySlot(tree, index, place.slotCount).map((items, slot) => {
              const where = place.slotCount > 1 ? `column ${slot + 1} of ${label}` : label;
              return (
                <div key={slot} className="ml-6 grid gap-3 border-l-2 border-border pl-4">
                  <Slot className="text-sm font-semibold">{place.slotCount > 1 ? `Column ${slot + 1}` : "Inside this section"}</Slot>
                  {items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Empty.</p>
                  ) : (
                    <SortableComponents className="grid gap-3">{items.map((i) => renderCard(i, inner))}</SortableComponents>
                  )}
                  <AddComponent
                    action={`${base}/components`}
                    id={`add-${placed.id}-${slot}`}
                    label={`Add a Component to ${where}`}
                    types={offeredInside}
                    into={{ parent: placed.id, slot }}
                  />
                </div>
              );
            })
          : null}
      </li>
    );
  }

  /** The settings panel's Component tab: the selected Component's settings form. */
  function componentSettings(index: number) {
    const placed = draft.components[index];
    const definition = componentRegistry.get(placed.type);
    if (definition?.frame === "fixed") {
      return <p className="text-sm text-muted-foreground">Each Page&apos;s own Components show here. Move it to put Components above or below them.</p>;
    }
    if (!definition) return <p className="text-sm text-muted-foreground">This Component is no longer in the library and is not shown on the Site.</p>;
    return (
      <form method="post" action={`${base}/components/${placed.id}`} noValidate className="grid gap-4">
        <SettingsFields
          idPrefix={`c-${placed.id}`}
          fields={definition.fields}
          values={settingsToForm(definition, placed.props)}
          problems={errorOnComponent === placed.id ? problems : []}
          media={media}
          content={content}
        />
        <Button type="submit" className="justify-self-start">
          {`Save ${definition.name}`}
        </Button>
      </form>
    );
  }

  return (
    <>
      <PageHeader
        title={draft.title}
        back={{
          href: adminPath(slug, `/sites/${page.site.id}`),
          label: `${page.site.name}: Pages`,
        }}
        actions={
          <>
            {page.hasDraft && page.isPublished ? (
              <form method="post" action={`${base}/discard`}>
                <Button type="submit" variant="ghost">
                  Discard unpublished changes
                </Button>
              </form>
            ) : null}
            <form method="post" action={`${base}/preview`} target="_blank">
              <Button type="submit" variant="outline">
                Preview<span className="sr-only"> (opens in a new tab)</span>
              </Button>
            </form>
            <form method="post" action={`${base}/publish`}>
              <Button type="submit" disabled={!page.hasDraft}>
                Publish
              </Button>
            </form>
          </>
        }
      >
        {page.detailOf ? <span className="mr-2">{`Detail layout for ${CONTENT_TYPES[page.detailOf].items}${page.detailTag ? ` tagged “${page.detailTag}”` : ""}, shown at`}</span> : null}
        <span className="mr-2">{draft.path}</span>
        <PageStatusBadge status={status} />
        {page.detailOf ? (
          <span className="mt-1 block">{`The preview shows it filled with ${CONTENT_TYPES[page.detailOf].sample}.`}</span>
        ) : null}
      </PageHeader>

      {notice ? <Notice className="mb-6">{NOTICES[notice]}</Notice> : null}
      <NeedsAttentionNotice problems={attention.get(page.id)} className="mb-6" />

      <FormChecks idPrefix="page" problems={summarised}>
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section aria-labelledby="components-heading" className="grid gap-3">
            <h2 id="components-heading" className="text-lg font-semibold">
              Components
            </h2>
            {page.isFrame ? (
              <p className="text-sm text-muted-foreground">
                The Site frame shows around every Page of the Site: put the header and announcement bar above the Page content, and the footer
                below.
              </p>
            ) : null}
            {draft.components.length === 0 ? (
              <p className="text-sm text-muted-foreground">This Page has no Components yet. Add one below.</p>
            ) : (
              <SortableComponents className="grid gap-3">{tree.roots.map((i) => renderCard(i, 3))}</SortableComponents>
            )}
            <AddComponent action={`${base}/components`} id="add-component" label="Add a Component" types={offeredAtTop} />
          </section>

          <aside id="settings" aria-labelledby="settings-heading" className="rounded-lg border bg-card lg:sticky lg:top-20">
            <h2 id="settings-heading" className="sr-only">
              Settings
            </h2>
            <nav aria-label="Settings" className="flex gap-1 border-b p-2">
              {selected ? (
                <Link href={selectHref(selected.id)} aria-current={tab === "component" ? "page" : undefined} className={tabClass}>
                  Component
                </Link>
              ) : (
                <span className={cn(tabClass, "text-muted-foreground")}>Component</span>
              )}
              <Link
                href={`${base}?tab=page${selected ? `&component=${encodeURIComponent(selected.id)}` : ""}#settings-title`}
                aria-current={tab === "page" ? "page" : undefined}
                className={tabClass}
              >
                {page.isFrame ? "About the frame" : "Page settings"}
              </Link>
            </nav>
            <div className="grid gap-4 p-5">
              {tab === "component" && selected ? (
                <>
                  <h3 id="settings-title" tabIndex={-1} className="font-heading text-base font-semibold">
                    {labelOf(selectedIndex)}
                  </h3>
                  {componentSettings(selectedIndex)}
                </>
              ) : (
                <>
                  {selected ? null : <p className="text-sm text-muted-foreground">Choose a Component in the list to change its settings.</p>}
                  <h3 id="settings-title" tabIndex={-1} className="font-heading text-base font-semibold">
                    {page.isFrame ? "About the frame" : "Page settings"}
                  </h3>
                  {page.isFrame ? (
                    <p className="text-sm text-muted-foreground">The Site frame has no settings of its own. Visitors see changes once you publish.</p>
                  ) : (
              <form method="post" action={`${base}/settings`} noValidate className="grid gap-4">
                <Field
                  id="page-title"
                  label="Title"
                  name="title"
                  check="title"
                  count="title"
                  summarised
                  defaultValue={draft.title}
                  error={errorOn("title")}
                />
                {page.detailOf ? (
                  <Field
                    id="page-slug"
                    label="URL pattern"
                    name="slug"
                    summarised
                    defaultValue={draft.path.slice(1)}
                    error={errorOn("slug")}
                    hint="Where each item is shown. Use {slug} for its URL name, and optionally {year} and {month} (its date), such as news/{slug} or gigs/{year}/{slug}."
                  />
                ) : page.isHome ? (
                  <>
                    <input type="hidden" name="slug" value="" />
                    <p className="text-sm text-muted-foreground">This is the home Page, at the Site&apos;s main address.</p>
                  </>
                ) : (
                  <Field
                    id="page-slug"
                    label="Address"
                    name="slug"
                    summarised
                    defaultValue={draft.path.slice(1)}
                    error={errorOn("slug")}
                    hint="Lower-case letters, numbers and hyphens, such as tour or news/archive."
                  />
                )}
                <Field
                  id="page-seoTitle"
                  label="Search title"
                  name="seoTitle"
                  check="seoTitle"
                  count="seoTitle"
                  summarised
                  defaultValue={draft.seoTitle ?? ""}
                  error={errorOn("seoTitle")}
                  hint="Shown in search results and browser tabs. Leave empty to use the title."
                />
                <Field
                  id="page-seoDescription"
                  label="Search description"
                  name="seoDescription"
                  check="seoDescription"
                  count="seoDescription"
                  summarised
                  defaultValue={draft.seoDescription ?? ""}
                  error={errorOn("seoDescription")}
                  hint={
                    draft.seoDescription ? (
                      "One or two sentences for search results."
                    ) : (
                      <>
                        One or two sentences for search results.{" "}
                        <span className="font-medium text-warning">There is none yet: search engines will pick some text from the Page instead.</span>
                      </>
                    )
                  }
                />
                {page.detailOf ? null : (
                  <div className="grid gap-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="page-hide-from-search"
                        name="hideFromSearch"
                        className="size-4 accent-primary"
                        defaultChecked={draft.hideFromSearch ?? false}
                        aria-describedby="page-hide-from-search-hint"
                      />
                      <Label htmlFor="page-hide-from-search">Keep out of search engines</Label>
                    </div>
                    <p id="page-hide-from-search-hint" className="text-sm text-muted-foreground">
                      Asks Google and others not to list this Page, such as a press kit or search results. Visitors can still open it.
                    </p>
                  </div>
                )}
                {page.detailOf ? null : (
                  <div className="grid gap-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="page-hide-frame"
                        name="hideFrame"
                        className="size-4 accent-primary"
                        defaultChecked={draft.hideFrame ?? false}
                        aria-describedby="page-hide-frame-hint"
                      />
                      <Label htmlFor="page-hide-frame">Show without the Site frame</Label>
                    </div>
                    <p id="page-hide-frame-hint" className="text-sm text-muted-foreground">
                      Leaves out the header, footer and announcement bar, so the Page looks like an app on a phone, such as your Link-in-bio page. Links to your privacy notice, accessibility statement and cookie settings still show.
                    </p>
                  </div>
                )}
                <Button type="submit" variant="secondary" className="justify-self-start">
                  Save settings
                </Button>
              </form>
                  )}
                  {layouts ? (
                    <PageLayoutSettings
                      action={base}
                      layouts={layouts}
                      error={errorOn("wireframe")}
                      done={query.layout === "changed" || query.layout === "undone" ? query.layout : undefined}
                    />
                  ) : null}
                  {page.isFrame || page.detailOf ? null : (
                    <HomeTakeoverSettings
                      action={`${base}/takeover`}
                      pageId={page.id}
                      isHome={page.isHome}
                      isPublished={page.isPublished}
                      plus={plus}
                      takeovers={takeovers}
                      errorOn={errorOn}
                      pagePath={(id) => adminPath(slug, `/pages/${id}?tab=page#takeover-title`)}
                      done={query.takeover === "booked" || query.takeover === "cancelled" ? query.takeover : undefined}
                    />
                  )}
                </>
              )}
            </div>
            <p className="border-t px-5 py-3 text-sm text-muted-foreground">
              {query.saved ? "Saved to Draft just now." : "Changes are saved as a Draft until you publish."}
            </p>
          </aside>
        </div>
      </FormChecks>
    </>
  );
}
