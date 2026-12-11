import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { gigName } from "../content/gig-names";
import { pages } from "../db/schema";
import type { ComponentContext, DetailItem } from "./definition";
import { defineComponent } from "./definition";

/**
 * Where a visitor is: breadcrumbs from Home through the published Pages
 * above this address to the Page or item shown, and a Back link to the
 * nearest Page above (none on top-level Pages). Addresses with no Page of
 * their own, such as /tour-dates/reviews, are skipped.
 */

type Crumb = { label: string; href: string };
type Whereabouts = { trail: Crumb[]; current: string; back: string | null };

/** "/tour-dates/reviews/x" → ["/tour-dates", "/tour-dates/reviews"]: the addresses above it, nearest last. */
export function addressesAbove(path: string): string[] {
  const parts = path.split("/").filter(Boolean);
  return parts.slice(0, -1).map((_, i) => `/${parts.slice(0, i + 1).join("/")}`);
}

/** What a Detail layout's item is called, as its own heading names it. */
function itemTitle(detail: DetailItem): string {
  switch (detail.type) {
    case "news":
      return detail.post.title;
    case "gig":
      return gigName(detail.gig);
    case "release":
      return detail.release.title;
    case "photo-gallery":
    case "video-gallery":
      return detail.gallery.title;
    case "song":
      return detail.song.title;
  }
}

async function whereabouts(context: ComponentContext): Promise<Whereabouts | null> {
  const path = context.basePath;
  if (path === "/") return null;
  const above = addressesAbove(path);
  const rows = await context.db
    .select({ path: pages.path, title: pages.title })
    .from(pages)
    .where(
      and(
        eq(pages.siteId, context.siteId),
        inArray(pages.path, context.detail ? above : [...above, path]),
        isNotNull(pages.publishedAt),
        isNull(pages.detailOf),
        eq(pages.isFrame, false),
      ),
    );
  const titles = new Map(rows.map((row) => [row.path, row.title]));
  const trail = above.filter((address) => titles.has(address)).map((address) => ({ label: titles.get(address)!, href: address }));
  const current = context.detail ? itemTitle(context.detail) : (titles.get(path) ?? "");
  return { trail, current, back: trail.at(-1)?.href ?? null };
}

const BackArrow = () => <span aria-hidden="true">← </span>;

const breadcrumbsSchema = z.object({ homeLabel: z.string().trim().max(40), showBack: z.boolean() });
type BreadcrumbsProps = z.infer<typeof breadcrumbsSchema>;

export function Breadcrumbs({ homeLabel, showBack, data }: BreadcrumbsProps & { data: Whereabouts | null }) {
  if (!data) return null;
  const links = [{ label: homeLabel || "Home", href: "/" }, ...data.trail];
  return (
    <nav className="c-breadcrumbs" aria-label="Breadcrumb">
      <ol className="c-breadcrumbs__trail">
        {links.map((crumb) => (
          <li key={crumb.href} className="c-breadcrumbs__item">
            <a className="c-breadcrumbs__link" href={crumb.href}>
              {crumb.label}
            </a>
          </li>
        ))}
        {data.current ? (
          <li className="c-breadcrumbs__item">
            <span className="c-breadcrumbs__current" aria-current="page">
              {data.current}
            </span>
          </li>
        ) : null}
      </ol>
      {showBack && data.back ? (
        <a className="c-breadcrumbs__back" href={data.back}>
          <BackArrow />
          Back
        </a>
      ) : null}
    </nav>
  );
}

export const breadcrumbsComponent = defineComponent<BreadcrumbsProps, Whereabouts | null>({
  type: "breadcrumbs",
  name: "Breadcrumbs",
  description: "Where the visitor is: Home, the Pages above this one, and this Page or item; with a Back link. Shows nothing on the home Page.",
  schema: breadcrumbsSchema,
  defaults: { homeLabel: "Home", showBack: true },
  fields: [
    { name: "homeLabel", label: "First link's words", kind: "text", hint: "Such as Home." },
    { name: "showBack", label: "Show a Back link to the Page above", kind: "checkbox", hint: "Not on top-level Pages." },
  ],
  load: (_props, context) => whereabouts(context),
  classNames: [
    { selector: ".c-breadcrumbs", description: "Breadcrumbs: the whole bar, with the Back link" },
    { selector: ".c-breadcrumbs__trail", description: "Breadcrumbs: the list of links" },
    { selector: ".c-breadcrumbs__item", description: "Breadcrumbs: one step (a / comes before every step after the first)" },
    { selector: ".c-breadcrumbs__link", description: "Breadcrumbs: a link to Home or a Page above" },
    { selector: ".c-breadcrumbs__current", description: "Breadcrumbs: this Page or item" },
    { selector: ".c-breadcrumbs__back", description: "Breadcrumbs: the Back link" },
  ],
  css: `.c-breadcrumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--bc-space-2);
  max-width: var(--bc-content-width);
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-breadcrumbs__trail {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.c-breadcrumbs__item + .c-breadcrumbs__item::before {
  content: "/";
  margin-inline-end: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}
.c-breadcrumbs__back {
  margin-inline-start: auto;
}`,
  render: Breadcrumbs,
});

const backLinkSchema = z.object({ label: z.string().trim().max(40) });
type BackLinkProps = z.infer<typeof backLinkSchema>;

export function BackLink({ label, data }: BackLinkProps & { data: string | null }) {
  if (!data) return null;
  return (
    <p className="c-back-link">
      <a href={data}>
        <BackArrow />
        {label || "Back"}
      </a>
    </p>
  );
}

export const backLinkComponent = defineComponent<BackLinkProps, string | null>({
  type: "back-link",
  name: "Back link",
  description: "A link back to the Page above this one, such as at the end of a News post. Shows nothing on top-level Pages.",
  schema: backLinkSchema,
  defaults: { label: "Back" },
  fields: [{ name: "label", label: "Words", kind: "text", hint: "Such as Back." }],
  load: async (_props, context) => (await whereabouts(context))?.back ?? null,
  classNames: [{ selector: ".c-back-link", description: "Back link: the paragraph holding it" }],
  css: `.c-back-link {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
  text-align: end;
}`,
  render: BackLink,
});
