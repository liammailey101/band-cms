import type { ComponentType, ReactNode } from "react";
import type { z } from "zod";
import type { Db } from "../db/client";
import type { ContentType, MediaKind } from "../db/schema";
import type { SiteGig } from "../content/gigs-public";
import type { SiteNewsPost } from "../content/news-public";
import type { SiteRelease } from "../content/releases-public";
import type { SitePhotoGallery } from "../content/photo-galleries-public";
import type { SiteVideoGallery } from "../content/video-galleries-public";
import type { SiteSong } from "../content/songs-public";
import type { ConsentChoice } from "../sites/consent";
import type { PlacedComponent } from "../sites/load-page";
import type { MediaLookup, ResolvedMedia } from "./media";
import type { CheckName, LIMITS } from "../admin/forms/rules";
import type { ProblemMessages } from "../admin/forms/problems";

/** How one setting is edited in the Page builder. Each kind maps a form value to a prop and back. */
export type SettingsField = {
  /** The prop this field sets. */
  name: string;
  label: string;
  hint?: string;
  /** The always-true rule the admin form checks this field with, in the browser as you leave it and again on the server. */
  check?: CheckName;
  /** The form's own wording for some of the rule's problems (see `need`). */
  messages?: ProblemMessages;
  /** Show a character counter against this limit. */
  count?: keyof typeof LIMITS;
  /** A question to ask, not a refusal: a date far ahead, or very long text. */
  warn?: "far-future" | "long-body";
  /** For a short answer (a country, a year): a box sized to it, not the form's full width. */
  short?: boolean;
  /** A textarea of one item a line in a small syntax, edited as rows instead (the text stored is the same). */
  rows?: "enquiry-questions";
} & (
  | { kind: "text" | "textarea" | "url" | "number" | "checkbox" | "rich-text" | "date" | "time" }
  | { kind: "select"; options: { value: string; label: string }[] }
  /** Picks an item of the Artist's media library; the setting holds its id, or "" for none. */
  | { kind: "media"; accept: MediaKind }
  /**
   * Picks an item of the Artist's Content, such as one Photo gallery (Sites
   * show it once it is published); the setting holds its id, or "" for
   * `emptyLabel` (such as the item a Detail layout is showing).
   */
  | { kind: "content"; contentType: ContentType; emptyLabel: string }
);

/** The item a Detail layout is showing, for the Components on it. */
export type DetailItem = { type: "news"; post: SiteNewsPost } | { type: "gig"; gig: SiteGig } | { type: "release"; release: SiteRelease }
  | { type: "photo-gallery"; gallery: SitePhotoGallery }
  | { type: "video-gallery"; gallery: SiteVideoGallery }
  | { type: "song"; song: SiteSong };

/** A Fan signed in to the Artist's Fan club, as Components see them. */
export type SignedInFan = { id: string; email: string; memberNumber: number; joinedAt: Date };

/** A Detail layout for the items of one tag, and the URL pattern it shows them at. */
export type TaggedDetailPattern = { contentType: ContentType; tag: string; pattern: string };

/**
 * What a Component's `load` gets to fetch its data: the Site being shown and
 * which part of it was asked for. Everything it reads must belong to
 * `artistId` (ADR 0001).
 */
export type ComponentContext = {
  db: Pick<Db, "select" | "selectDistinct" | "execute">;
  artistId: string;
  siteId: string;
  /** The Page's own address, without any page number, such as "/news". */
  basePath: string;
  /** Which page of a paged list was asked for (src/components/paging.tsx); 1 unless the address ends /page/N. */
  pageNumber: number;
  /**
   * The address's query string, for filters visitors choose (such as the gig
   * archive's year). Paging stays in the path; filters ride along as `?...`.
   * Read the parameters a Component uses every time, not only when another one is set: cached pages
   * are kept by the parameters their Components read (src/sites/page-cache.ts).
   */
  query: URLSearchParams;
  /** Now, for whether a scheduled item is live yet, or a Gig upcoming. */
  now: Date;
  /** On a Detail layout, the item it is showing (or a sample in its preview); otherwise null. */
  detail: DetailItem | null;
  /** Where this Site shows each Content type's items: the URL pattern of its Detail layout, if it has one. */
  detailPatterns: Partial<Record<ContentType, string>>;
  /** Detail layouts of one tag (such as live reviews), by tag: posts with that tag show at its pattern instead. */
  taggedDetailPatterns?: TaggedDetailPattern[];
  /** The Fan signed in to this Artist's Fan club on this Site, if any (never set in previews). */
  fan?: SignedInFan | null;
  /**
   * The visitor's cookie choice (src/sites/consent.ts): null before they
   * choose. Players that set cookies load only on "all"; previews count as "all".
   */
  consent?: ConsentChoice | null;
  /** Whether this is a Draft preview rather than the live Site: forms that send something work only on the live Site. */
  isPreview?: boolean;
  /**
   * The live Component's own id, set for each Component's `load` (null in a
   * Draft, whose Components have none), so a form can name the Component it
   * belongs to when it is sent.
   */
  componentId?: string | null;
  /** Every Component on the Page, so one can follow another's settings (a news strip leaving out the post the Hero banner leads with). */
  pageComponents?: readonly PlacedComponent[];
  /**
   * The Page as visitors know it, for breadcrumbs: its address (a Detail
   * layout's item address, or the Draft's own address in a preview) and its
   * title (the item's, on a Detail layout).
   */
  shown?: { address: string; title: string };
  /**
   * A New Site wizard's preview (#295): the Artist as the wizard names it,
   * who may not exist yet, and the photos given for the Site, which lead the
   * Artist's pictures.
   */
  previewArtist?: { name: string; photos: readonly ResolvedMedia[] };
};

/**
 * Everything the platform needs to know about one Component type. Adding a
 * Component to the library means writing one of these and registering it:
 * the Page builder, validation and rendering all work from it.
 */
export type ComponentDefinition<Props extends Record<string, unknown> = Record<string, unknown>, Data = unknown> = {
  /** Stored name, e.g. "rich-text". Never change it once Pages use it. */
  type: string;
  /** What Designers see, e.g. "Rich text". */
  name: string;
  description: string;
  /** The settings schema: every save is validated against it. */
  schema: z.ZodType<Props>;
  /** Settings for a newly added Component; must pass the schema. */
  defaults: Props;
  /** One form field per setting, in order. */
  fields: SettingsField[];
  /**
   * Base CSS, emitted in the `components` cascade layer. Use only the
   * Component's own `c-<type>` class names (a public contract custom CSS
   * targets) and Theme tokens (`var(--bc-*)`), never fixed colours or fonts.
   */
  css?: string;
  /**
   * The class names custom CSS may target, with what each styles. A public
   * contract: shown to Designers and listed in docs/site-css.md, so never
   * rename one once released.
   */
  classNames: { selector: string; description: string }[];
  /**
   * Set on layout Components (CONTEXT.md: Layout Component), the only ones
   * that hold other Components. `slots` says how many places (columns) it has
   * with these settings; Components saved in a slot past the last show in the
   * last. `holdsLayouts` lets a layout Component that holds none itself (such
   * as Columns) go inside it.
   */
  container?: { slots: (props: Props) => number; holdsLayouts: boolean };
  /**
   * Site chrome (header, footer, announcement bar): added only to the Site
   * frame (CONTEXT.md: Site frame), at most once, and never inside a layout
   * Component. "fixed" marks the place each Page's own Components go: the
   * frame always has exactly one, which can be moved but not added or removed.
   */
  frame?: "once" | "fixed";
  /** Set when the Component shows the item of a Detail layout: it is offered only on that Content type's layout. */
  detailOf?: ContentType;
  /**
   * Fetches what the Component shows beyond its settings, such as a list of
   * News posts, before the Page renders. Given to `render` as `data`. A list
   * that pages returns `paging` (see `PagedData`), so a page number past its
   * end is not found.
   */
  load?: (props: Props, context: ComponentContext) => Promise<Data>;
  /**
   * Set when what `load` returns differs for each visitor or each view, other than by the signed-in
   * Fan (which is noticed by itself), such as a form's signed shown-time or search results: it is
   * loaded on every view rather than kept with the cached page (src/sites/page-cache.ts).
   */
  perVisitor?: true;
  /**
   * Renders the Component. `media` finds the Artist's media by id, for
   * settings of kind "media"; `data` is what `load` returned; `slots` holds a
   * layout Component's contents, one entry per slot (empty for the rest).
   */
  render: ComponentType<Props & { media: MediaLookup; data: Data; slots: ReactNode[] }>;
};

/** Declare a Component, keeping its props and data types checked across schema, defaults, loader and renderer. */
export function defineComponent<Props extends Record<string, unknown>, Data = undefined>(definition: ComponentDefinition<Props, Data>) {
  return definition as unknown as ComponentDefinition<Record<string, unknown>, unknown>;
}
