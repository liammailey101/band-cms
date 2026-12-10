import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { PageStatusBadge } from "@/admin/components/page-status-badge";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { NativeSelect, NativeSelectOption } from "@/admin/ui/native-select";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { componentRegistry } from "@/components/registry";
import { settingsToForm } from "@/components/settings";
import { getDb } from "@/db/client";
import { CONTENT_TYPE_NAMES } from "@/admin/content-types";
import { contentPickerOptions } from "@/admin/content-options";
import { mediaPickerOptions } from "@/admin/media-options";
import { mediaIdsOf } from "@/components/registry";
import { editablePage } from "@/page-builder/page-builder";

type Props = {
  params: Promise<{ workspace: string; page: string }>;
  searchParams: Promise<{
    error?: string;
    field?: string;
    component?: string;
    published?: string;
    discarded?: string;
    removed?: string;
  }>;
};

export const metadata: Metadata = { title: "Edit Page" };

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
  const [media, content] = await Promise.all([
    mediaPickerOptions(getDb(), staff, slug, page.site.artistId, mediaIdsOf(draft)),
    contentPickerOptions(getDb(), staff, page.site.artistId),
  ]);
  const error = workspaceErrorMessage(query.error);
  const errorOnComponent = query.component && draft.components.some((c) => c.id === query.component) ? query.component : null;
  // A refused Page setting is marked on its field; the banner above sums it up either way.
  const errorOn = (name: string) => (error && !errorOnComponent && query.field === name ? error : null);
  const notice = (Object.keys(NOTICES) as (keyof typeof NOTICES)[]).find((key) => query[key]);
  const base = adminPath(slug, `/pages/${page.id}`);
  const status = !page.isPublished ? "unpublished" : page.hasDraft ? "changed" : "published";

  return (
    <>
      <PageHeader title={draft.title} back={{ href: adminPath(slug, `/sites/${page.site.id}`), label: `${page.site.name}: Pages` }}>
        {page.detailOf ? <span className="mr-2">{`Detail layout for ${CONTENT_TYPE_NAMES[page.detailOf].items}, shown at`}</span> : null}
        <span className="mr-2">{draft.path}</span>
        <PageStatusBadge status={status} />
        {page.detailOf ? (
          <span className="mt-1 block">{`The preview shows it filled with ${CONTENT_TYPE_NAMES[page.detailOf].sample}.`}</span>
        ) : null}
      </PageHeader>

      {notice ? <Notice className="mb-6">{NOTICES[notice]}</Notice> : null}
      <FormError message={error} className="mb-6" />

      <div className="mb-8 flex flex-wrap items-center gap-3">
        <form method="post" action={`${base}/publish`}>
          <Button type="submit" disabled={!page.hasDraft}>
            Publish
          </Button>
        </form>
        <form method="post" action={`${base}/preview`} target="_blank">
          <Button type="submit" variant="outline">
            Preview<span className="sr-only"> (opens in a new tab)</span>
          </Button>
        </form>
        {page.hasDraft && page.isPublished ? (
          <form method="post" action={`${base}/discard`}>
            <Button type="submit" variant="ghost">
              Discard unpublished changes
            </Button>
          </form>
        ) : null}
        <p className="text-sm text-muted-foreground">Changes are saved as a Draft. Visitors see them only after you publish.</p>
      </div>

      <div className="grid gap-6">
        <SectionCard title="Page settings">
          <form method="post" action={`${base}/settings`} className="grid gap-4">
            <Field
              id="page-title"
              label="Title"
              name="title"
              required
              maxLength={200}
              defaultValue={draft.title}
              error={errorOn("title")}
            />
            {page.detailOf ? (
              <Field
                id="page-slug"
                label="URL pattern"
                name="slug"
                required
                maxLength={200}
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
                required
                maxLength={200}
                defaultValue={draft.path.slice(1)}
                error={errorOn("slug")}
                hint="Lower-case letters, numbers and hyphens, such as tour or news/archive."
              />
            )}
            <Field
              id="page-seo-title"
              label="Search title"
              name="seoTitle"
              maxLength={70}
              defaultValue={draft.seoTitle ?? ""}
              error={errorOn("seoTitle")}
              hint="Shown in search results and browser tabs. Leave empty to use the title."
            />
            <Field
              id="page-seo-description"
              label="Search description"
              name="seoDescription"
              maxLength={300}
              defaultValue={draft.seoDescription ?? ""}
              error={errorOn("seoDescription")}
              hint="One or two sentences for search results."
            />
            <Button type="submit" variant="secondary" className="justify-self-start">
              Save settings
            </Button>
          </form>
        </SectionCard>

        <section aria-labelledby="components-heading" className="grid gap-4">
          <h2 id="components-heading" className="text-lg font-semibold">
            Components
          </h2>
          {draft.components.length === 0 ? (
            <p className="text-sm text-muted-foreground">This Page has no Components yet. Add one below.</p>
          ) : (
            <ol className="grid gap-4">
              {draft.components.map((placed, index) => {
                const definition = componentRegistry.get(placed.type);
                const label = `${index + 1}. ${definition?.name ?? placed.type}`;
                const componentBase = `${base}/components/${placed.id}`;
                const invalid =
                  errorOnComponent === placed.id && query.field && error ? { field: query.field, message: error } : null;
                return (
                  <li key={placed.id} id={`c-${placed.id}`} tabIndex={-1}>
                    <SectionCard title={label}>
                      {definition ? (
                        <form method="post" action={componentBase} className="grid gap-4">
                          <SettingsFields
                            idPrefix={`c-${placed.id}`}
                            fields={definition.fields}
                            values={settingsToForm(definition, placed.props)}
                            invalid={invalid}
                            media={media}
                            content={content}
                          />
                          <Button type="submit" variant="secondary" className="justify-self-start">
                            {`Save ${definition.name}`}
                          </Button>
                        </form>
                      ) : (
                        <p className="text-sm text-muted-foreground">This Component is no longer in the library and is not shown on the Site.</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <form method="post" action={`${componentBase}/move`}>
                          <input type="hidden" name="direction" value="up" />
                          <Button type="submit" variant="outline" size="sm" disabled={index === 0}>
                            Move up<span className="sr-only">{`: ${label}`}</span>
                          </Button>
                        </form>
                        <form method="post" action={`${componentBase}/move`}>
                          <input type="hidden" name="direction" value="down" />
                          <Button type="submit" variant="outline" size="sm" disabled={index === draft.components.length - 1}>
                            Move down<span className="sr-only">{`: ${label}`}</span>
                          </Button>
                        </form>
                        <form method="post" action={`${componentBase}/remove`}>
                          <Button type="submit" variant="destructive" size="sm">
                            Remove<span className="sr-only">{`: ${label}`}</span>
                          </Button>
                        </form>
                      </div>
                    </SectionCard>
                  </li>
                );
              })}
            </ol>
          )}
          <form method="post" action={`${base}/components`} className="flex flex-wrap items-end gap-3">
            <div className="grid gap-2">
              <Label htmlFor="add-component">Add a Component</Label>
              <NativeSelect id="add-component" name="type">
                {componentRegistry.offeredOn(page.detailOf).map((definition) => (
                  <NativeSelectOption key={definition.type} value={definition.type}>
                    {`${definition.name}: ${definition.description}`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <Button type="submit">Add</Button>
          </form>
        </section>
      </div>
    </>
  );
}
