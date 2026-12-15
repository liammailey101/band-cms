import { z } from "zod";
import { formatSiteDate, isoSiteDate } from "../content/dates";
import { liveNews, liveNewsPost, type SiteNewsPost } from "../content/news-public";
import { fillUrlPattern } from "../content/url-pattern";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { focusStyle, resolveMedia, type MediaLookup, type ResolvedMedia } from "./media";
import { leaveOutTagsField, leaveOutTagsSchema, leftOutTags, tagFilterField, tagFilterSchema } from "./list-filter";
import { detailPatternFor } from "./detail-links";
import { leadingColumns } from "./leading-columns";
import { listPageNumber, listPagingParts, listShowingFields, listShowingSchema, LIST_SHOWING_DEFAULTS, pagingFields, pagingSchema, pageWindow, type PagedData } from "./paging";
import { moreLinkSchema } from "./site-links";
import { RichTextBlocks } from "./rich-text";
import { loadListMedia, sampleNewsPosts, showSamples } from "../content/sample-content";

/**
 * News Components: the paged news list and latest news strip, which list
 * the Artist's live News posts on any Page, and the parts of the news Detail
 * layout, which show the one post its address names.
 */

/** A post as a list shows it. `href` is null when the Site has no news Detail layout to link to. */
export type ListedPost = {
  id: string;
  title: string;
  summary: string;
  /** "" when not given. */
  author: string;
  publishedAt: Date;
  tags: string[];
  href: string | null;
  cover: ResolvedMedia | null;
};


function linkTo(pattern: string | undefined, post: SiteNewsPost) {
  return pattern ? fillUrlPattern(pattern, { slug: post.slug, date: post.publishedAt }) : null;
}

/** A Hero banner's settings for featuring a News post (src/components/media-blocks.tsx), as a news strip reads them. */
const heroFeatureSchema = z.object({ featureNews: z.literal(true), featuredPost: z.union([z.uuid(), z.literal("")]).default(""), featuredLeaveOut: leaveOutTagsSchema });

/** The News post a Hero banner features: the one Editors picked (`featuredPost`) if it is live, else the newest. */
export async function featuredNewsPost(context: ComponentContext, featuredPost: string, leaveOut = ""): Promise<ListedPost | null> {
  const post =
    (featuredPost ? await liveNewsPost(context.db, context.artistId, { id: featuredPost }, context.now) : null) ??
    (await liveNews(context.db, context.artistId, { now: context.now, leaveOut: leftOutTags(leaveOut), limit: 1 })).posts[0];
  return post ? (await listed([post], context))[0] : null;
}

/** The post the Page's first Hero banner set to feature one shows, so a news strip on the same Page can leave it out; null when none is. */
async function postFeaturedOnPage(context: ComponentContext) {
  for (const placed of context.pageComponents ?? []) {
    if (placed.type !== "hero-banner") continue;
    const settings = heroFeatureSchema.safeParse(placed.props);
    if (settings.success) return featuredNewsPost(context, settings.data.featuredPost, settings.data.featuredLeaveOut);
  }
  return null;
}

/** Posts ready to list: each with its address on this Site and its cover image, if it has them. */
async function listed(posts: SiteNewsPost[], context: ComponentContext): Promise<ListedPost[]> {
  const covers = await loadListMedia(context, posts.map((p) => p.coverImage).filter((id): id is string => !!id));
  return posts.map((post) => {
    const cover = post.coverImage ? covers.get(post.coverImage) : undefined;
    return {
      id: post.id,
      title: post.title,
      summary: post.summary,
      author: post.author,
      publishedAt: post.publishedAt,
      tags: post.tags,
      href: linkTo(detailPatternFor(context, "news", post.tags), post),
      cover: cover?.kind === "image" ? resolveMedia(cover) : null,
    };
  });
}

/** A post's date line: its date, then " · By" its author when it has one and `showAuthor` is on. Nothing when neither shows. */
function PostByline({ block, publishedAt, author, showDate = true, showAuthor, dateStyle = "long" }: {
  block: string;
  publishedAt: Date;
  author: string;
  showDate?: boolean;
  showAuthor: boolean;
  dateStyle?: "short" | "long";
}) {
  const byline = showAuthor && author ? `By ${author}` : "";
  if (!showDate && !byline) return null;
  return (
    <p className={`${block}__date`}>
      {showDate ? <time dateTime={isoSiteDate(publishedAt)}>{formatSiteDate(publishedAt, dateStyle)}</time> : null}
      {showDate && byline ? " · " : null}
      {byline ? <span className={`${block}__author`}>{byline}</span> : null}
    </p>
  );
}

/**
 * One post in a list. `block` is the list Component's class name, so each
 * keeps to its own class names. The cover is decorative here: the linked
 * title beside it says what the post is. As a `box` (the latest news strip's
 * boxes layout) it reads date, title, cover, summary, with a short date;
 * otherwise cover, title, date, summary.
 */
function ListedPostItem({ post, block, headingLevel, showSummary, showCover, showAuthor, shape = "item", bylineFirst = false, dateStyle, className }: {
  post: ListedPost;
  block: string;
  headingLevel: 2 | 3;
  showSummary: boolean;
  showCover: boolean;
  showAuthor: boolean;
  /**
   * "item": cover, title, date, summary. "box" (the latest news strip's boxes,
   * a list's leading columns): date, title, cover, summary, with a short date
   * by default. "row": the cover as a thumbnail of its own shape (within
   * limits) beside the words, which go in a `__text` block.
   */
  shape?: "item" | "box" | "row";
  /** Cover, date, title (rather than cover, title, date). */
  bylineFirst?: boolean;
  /** The date's style; boxes default to short, others to long. */
  dateStyle?: "short" | "long";
  className?: string;
}) {
  const Heading = `h${headingLevel}` as const;
  const image = (cover: ResolvedMedia, className: string | undefined, sizes: string) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={cover.src}
      style={focusStyle(cover)}
      srcSet={cover.srcSet}
      sizes={sizes}
      alt=""
      width={cover.width ?? undefined}
      height={cover.height ?? undefined}
      loading="lazy"
      decoding="async"
    />
  );
  const cover = !showCover || !post.cover
    ? null
    : shape === "row"
      ? (
        // The frame keeps the photo's own shape within limits, and clips it when it zooms.
        <span className={`${block}__thumb`} style={{ [`--${block}-thumb-shape`]: thumbnailShape(post.cover) } as React.CSSProperties}>
          {image(post.cover, undefined, "(min-width: 40rem) 15rem, 10rem")}
        </span>
      )
      : image(post.cover, `${block}__cover`, "(min-width: 40rem) 20rem, 100vw");
  const summary = showSummary && post.summary ? <p className={`${block}__summary`}>{post.summary}</p> : null;
  const title = <Heading className={`${block}__title`}>{post.href ? <a href={post.href}>{post.title}</a> : post.title}</Heading>;
  const byline = <PostByline block={block} publishedAt={post.publishedAt} author={post.author} showAuthor={showAuthor} dateStyle={dateStyle ?? (shape === "box" ? "short" : "long")} />;
  return (
    <li className={className ? `${block}__item ${className}` : `${block}__item`}>
      <article>
        {shape === "row" ? (
          <>
            {cover}
            <div className={`${block}__text`}>
              {bylineFirst ? byline : null}
              {title}
              {bylineFirst ? null : byline}
              {summary}
            </div>
          </>
        ) : shape === "box" ? (
          <>
            {byline}
            {title}
            {cover}
            {summary}
          </>
        ) : (
          // The cover comes after the title in source (Inclusive Components cards), and shows above it (CSS order).
          <>
            {bylineFirst ? byline : null}
            {title}
            {cover}
            {bylineFirst ? null : byline}
            {summary}
          </>
        )}
      </article>
    </li>
  );
}

/** The leading columns (src/components/leading-columns.ts) for listed posts: a post leads with its cover in a column of its own. */
function postColumns(posts: ListedPost[], options: { most: number; tooTall?: number }) {
  return leadingColumns(
    posts.map((post) => ({ ...post, hasCover: post.cover !== null })),
    options,
  );
}

/** A row thumbnail's width for its height: the image's own, kept between tall-ish (0.7) and wide (1.8), as the old Undertones news rows did. */
function thumbnailShape({ width, height }: ResolvedMedia) {
  if (!width || !height) return "4 / 3";
  return String(Math.round(Math.min(1.8, Math.max(0.7, width / height)) * 1000) / 1000);
}

const AUTHOR_FIELD = { name: "showAuthor", label: "Show authors", kind: "checkbox", hint: "As By and the name after the date, for posts given an author." } as const;

const LIST_LAYOUTS = [
  { value: "list", label: "List: title, date and summary" },
  { value: "cards", label: "Cards: cover image, title, date and summary" },
  { value: "headlines", label: "Headlines: title and date only" },
  { value: "rows", label: "Rows: a small cover beside the title, date and summary" },
] as const;

/** A list's first page may be led by this many of its newest posts (`leadingPosts`), in three columns: at least one a column, and at most five. */
const FEWEST_LEADING = 3;
const MOST_LEADING = 5;

/** The leading columns on a list's first page may grow taller than the home page's boxes: the list has the room. */
const LIST_ROW_TOO_TALL = 620;

const newsListSchema = z.object({
  heading: z.string().trim().max(200),
  pageSize: z.number().int().min(1).max(50),
  tag: tagFilterSchema,
  leaveOut: leaveOutTagsSchema,
  layout: z.enum(["list", "cards", "headlines", "rows"]),
  leadingPosts: z
    .number()
    .int()
    .min(0)
    .max(MOST_LEADING)
    .refine((n) => n === 0 || n >= FEWEST_LEADING, `Use 0, or from ${FEWEST_LEADING} to ${MOST_LEADING}.`)
    .default(0),
  showAuthor: z.boolean().default(true),
  bylineFirst: z.boolean().default(false),
  shortDates: z.boolean().default(false),
  ...pagingSchema,
  ...listShowingSchema,
});
type NewsListProps = z.infer<typeof newsListSchema>;
type NewsListData = PagedData & { posts: ListedPost[]; basePath: string; total: number };

/** The paged news list: the Artist's live News posts, newest first, a page at a time at stable addresses. */
export function NewsList({ heading, layout, leadingPosts, showAuthor, bylineFirst, shortDates, pageParam, anchor, emptyText, hideWhenEmpty, data, ...showing }: NewsListProps & { data: NewsListData }) {
  const { paging, basePath } = data;
  const headingLevel = heading ? 3 : 2;
  const dateStyle = shortDates ? "short" : "long";
  // The first page's newest posts lead it in columns (src/components/leading-columns.ts); the rest of that page lists below.
  const leading = leadingPosts > 0 && paging.pageNumber === 1 ? postColumns(data.posts, { most: leadingPosts, tooTall: LIST_ROW_TOO_TALL }) : [];
  const led = new Set(leading.flat().map((post) => post.id));
  const posts = data.posts.filter((post) => !led.has(post.id));
  if (data.posts.length === 0 && hideWhenEmpty) return null;
  const parts = listPagingParts(showing, {
    basePath,
    pageNumber: paging.pageNumber,
    pageCount: paging.pageCount,
    label: heading ? `${heading}: pages` : "News pages",
    param: pageParam,
    anchor,
    total: data.total,
    items: "posts",
  });
  return (
    <section className={`c-news-list c-news-list--${layout}${leading.length > 0 ? " c-news-list--with-lead" : ""}`} aria-label={heading ? undefined : "News"} id={anchor || undefined}>
      {heading ? <h2 className="c-news-list__heading">{heading}</h2> : null}
      {parts.above}
      {leading.length > 0 ? (
        <div className="c-news-list__lead">
          {leading.map((column) => (
            <ul key={column[0].id} className="c-news-list__column">
              {column.map((post) => (
                <ListedPostItem key={post.id} post={post} block="c-news-list" headingLevel={headingLevel} showSummary showCover showAuthor={showAuthor} shape="box" dateStyle={dateStyle} />
              ))}
            </ul>
          ))}
        </div>
      ) : null}
      {data.posts.length === 0 ? (
        <p className="c-news-list__empty">{emptyText || "No news yet."}</p>
      ) : posts.length > 0 ? (
        <ul className="c-news-list__items">
          {posts.map((post) => (
            <ListedPostItem
              key={post.id}
              post={post}
              block="c-news-list"
              headingLevel={headingLevel}
              showSummary={layout !== "headlines"}
              showCover={layout === "cards" || layout === "rows"}
              shape={layout === "rows" ? "row" : "item"}
              showAuthor={showAuthor}
              bylineFirst={bylineFirst}
              dateStyle={dateStyle}
            />
          ))}
        </ul>
      ) : null}
      {parts.below}
    </section>
  );
}

export const newsListComponent = defineComponent<NewsListProps, NewsListData>({
  type: "news-list",
  name: "Paged news list",
  description: "The Artist's News posts, newest first, a page at a time.",
  schema: newsListSchema,
  defaults: { heading: "", pageSize: 10, tag: "", leaveOut: "", layout: "list", leadingPosts: 0, showAuthor: true, bylineFirst: false, shortDates: false, pageParam: "", anchor: "", ...LIST_SHOWING_DEFAULTS },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional, such as News." },
    { name: "pageSize", label: "Posts per page", kind: "number", hint: "From 1 to 50." },
    tagFilterField("posts"),
    leaveOutTagsField("posts"),
    { name: "layout", label: "Layout", kind: "select", options: [...LIST_LAYOUTS] },
    {
      name: "leadingPosts",
      label: "Posts leading the first page",
      kind: "number",
      hint: `0 for none, or from ${FEWEST_LEADING} to ${MOST_LEADING}: up to that many of the first page's newest posts show in three columns above the rest, as many as fit evenly, each with a cover in a column of its own.`,
    },
    AUTHOR_FIELD,
    { name: "bylineFirst", label: "Put each post's date and author above its title", kind: "checkbox" },
    { name: "shortDates", label: "Short dates (5 Nov 2026)", kind: "checkbox" },
    ...pagingFields,
    ...listShowingFields("posts"),
  ],
  async load({ pageSize, tag, leaveOut, pageParam }, context) {
    const pageNumber = listPageNumber(context, pageParam);
    const { offset, limit } = pageWindow(0, pageSize, pageNumber);
    const found = await liveNews(context.db, context.artistId, { now: context.now, tag: tag || undefined, leaveOut: leftOutTags(leaveOut), limit, offset });
    const samples = (await showSamples(context, "news", found.total)) ? sampleNewsPosts(pageSize, context.now) : null;
    const { posts, total } = samples ? { posts: samples, total: samples.length } : found;
    const { pageCount } = pageWindow(total, pageSize, pageNumber);
    return { posts: await listed(posts, context), total, paging: { pageNumber, pageCount, ...(pageParam ? { param: pageParam } : {}) }, basePath: context.basePath };
  },
  classNames: [
    { selector: ".c-news-list", description: "The whole list, with its heading and page links" },
    { selector: ".c-news-list--list, .c-news-list--cards, .c-news-list--headlines, .c-news-list--rows", description: "Its layout setting" },
    { selector: ".c-news-list--with-lead", description: "A list whose first page is led by posts in columns" },
    { selector: ".c-news-list__lead", description: "The columns of posts leading the first page" },
    { selector: ".c-news-list__column", description: "One column of leading posts" },
    { selector: ".c-news-list__thumb", description: "The frame of a post's small cover beside its words (rows layout); --c-news-list-thumb-shape is the photo's own shape, within limits" },
    { selector: ".c-news-list__thumb img", description: "A post's small cover in its frame" },
    { selector: ".c-news-list__text", description: "A post's date, title and summary beside its cover (rows layout)" },
    { selector: ".c-news-list__heading", description: "Its heading" },
    { selector: ".c-news-list__items", description: "The list of posts" },
    { selector: ".c-news-list__item", description: "One post" },
    { selector: ".c-news-list__cover", description: "A post's cover image (cards layout)" },
    { selector: ".c-news-list__title", description: "A post's title, linking to it" },
    { selector: ".c-news-list__date", description: "A post's date, and its author when shown" },
    { selector: ".c-news-list__author", description: "A post's author (By and the name)" },
    { selector: ".c-news-list__summary", description: "A post's summary" },
    { selector: ".c-news-list__empty", description: "Shown when there is no news" },
  ],
  css: `.c-news-list {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-news-list--cards,
.c-news-list--rows,
.c-news-list--with-lead {
  max-width: var(--bc-content-width);
}
.c-news-list__lead {
  display: grid;
  gap: var(--bc-space-4);
  margin-block-end: var(--bc-space-5);
}
@media (min-width: 48em) {
  .c-news-list__lead {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
  }
}
.c-news-list__column {
  display: flex;
  flex-direction: column;
  gap: var(--bc-space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}
.c-news-list__lead .c-news-list__cover {
  display: block;
  width: auto;
  max-width: 100%;
  height: 14rem;
  aspect-ratio: auto;
  object-fit: contain;
  object-position: left;
  border-radius: 0;
  margin-block: var(--bc-space-2);
}
.c-news-list--rows .c-news-list__items > .c-news-list__item > article {
  display: flex;
  align-items: flex-start;
  gap: var(--bc-space-3);
}
.c-news-list__thumb {
  flex-shrink: 0;
  height: 5rem;
  aspect-ratio: var(--c-news-list-thumb-shape, 4 / 3);
  overflow: hidden;
  border-radius: var(--bc-radius);
}
.c-news-list__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
@media (min-width: 40em) {
  .c-news-list__thumb {
    height: 8rem;
  }
}
.c-news-list__text {
  flex: 1;
  min-width: 0;
}
.c-news-list__heading {
  margin-block-end: var(--bc-space-3);
}
.c-news-list__items {
  display: grid;
  gap: var(--bc-space-4);
  padding: 0;
  list-style: none;
}
.c-news-list--cards .c-news-list__items {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr));
}
.c-news-list--headlines .c-news-list__items {
  gap: var(--bc-space-2);
}
.c-news-list--cards .c-news-list__items > .c-news-list__item > article {
  display: flex;
  flex-direction: column;
}
.c-news-list--cards .c-news-list__items > .c-news-list__item > article > .c-news-list__cover {
  order: -1;
}
.c-news-list__cover {
  width: 100%;
  aspect-ratio: 3 / 2;
  object-fit: cover;
  border-radius: var(--bc-radius);
  margin-block-end: var(--bc-space-2);
}
.c-news-list__date {
  color: var(--bc-color-muted-text);
}
.c-news-list__summary {
  margin-block-start: var(--bc-space-1);
}`,
  render: NewsList,
});

const newsLatestSchema = z.object({
  heading: z.string().trim().max(200),
  count: z.number().int().min(1).max(12),
  tag: tagFilterSchema,
  leaveOut: leaveOutTagsSchema,
  moreLink: moreLinkSchema,
  moreLabel: z.string().trim().max(60),
  // Off: a home page's strip of headlines rarely names authors (the old Undertones home page didn't).
  showAuthor: z.boolean().default(false),
  layout: z.enum(["row", "boxes"]).default("row"),
  leaveOutFeatured: z.boolean().default(false),
});
type NewsLatestProps = z.infer<typeof newsLatestSchema>;
/** `featured`: the post the Page's Hero banner leads with, when this strip leaves it out (it then shows first on phones only, where the banner leaves it off). */
type NewsLatestData = { posts: ListedPost[]; featured: ListedPost | null };

/** On phones the boxes layout shows this many boxes, the featured post counting as one; the rest show from tablet width. */
const PHONE_BOXES = 3;

/**
 * The boxes layout: the featured post first on phones only, then the posts in
 * the leading columns (src/components/leading-columns.ts). Phones show the
 * first few boxes; tablets and wider show every column side by side.
 */
function NewsBoxes({ posts, featured, most, headingLevel, showAuthor }: {
  posts: ListedPost[];
  featured: ListedPost | null;
  most: number;
  headingLevel: 2 | 3;
  showAuthor: boolean;
}) {
  const columns = postColumns(posts, { most });
  // Boxes in reading order (the featured post first) past the phone's share are for wider screens only.
  const firstPlace = featured ? 1 : 0;
  const wideOnly = new Set(columns.flat().filter((_, i) => firstPlace + i >= PHONE_BOXES).map((post) => post.id));
  const box = (post: ListedPost, extra?: string) => (
    <ListedPostItem key={post.id} post={post} block="c-news-latest" headingLevel={headingLevel} showSummary showCover showAuthor={showAuthor} shape="box" className={extra} />
  );
  return (
    <div className="c-news-latest__boxes">
      {featured ? <ul className="c-news-latest__column c-news-latest__column--featured">{box(featured)}</ul> : null}
      {columns.map((column) => (
        <ul key={column[0].id} className="c-news-latest__column">
          {column.map((post) => box(post, wideOnly.has(post.id) ? "c-news-latest__item--wide-only" : undefined))}
        </ul>
      ))}
    </div>
  );
}

/** The latest news strip: the newest few posts, in a row or as boxes, with a link to all the news. */
export function NewsLatest({ heading, count, moreLink, moreLabel, showAuthor, layout, data }: NewsLatestProps & { data: NewsLatestData }) {
  if (data.posts.length === 0 && !data.featured) return null;
  const headingLevel = heading ? 3 : 2;
  return (
    <section className={`c-news-latest c-news-latest--${layout}`} aria-label={heading ? undefined : "Latest news"}>
      {heading ? <h2 className="c-news-latest__heading">{heading}</h2> : null}
      {layout === "boxes" ? (
        <NewsBoxes posts={data.posts} featured={data.featured} most={count} headingLevel={headingLevel} showAuthor={showAuthor} />
      ) : (
        <ul className="c-news-latest__items">
          {data.featured ? <ListedPostItem post={data.featured} block="c-news-latest" headingLevel={headingLevel} showSummary={false} showCover showAuthor={showAuthor} className="c-news-latest__item--featured" /> : null}
          {data.posts.map((post) => (
            <ListedPostItem key={post.id} post={post} block="c-news-latest" headingLevel={headingLevel} showSummary={false} showCover showAuthor={showAuthor} />
          ))}
        </ul>
      )}
      {moreLink ? (
        <p className="c-news-latest__more">
          <a href={moreLink} className="bc-button">
            {moreLabel || "All news"}
          </a>
        </p>
      ) : null}
    </section>
  );
}

export const newsLatestComponent = defineComponent<NewsLatestProps, NewsLatestData>({
  type: "news-latest",
  name: "Latest news strip",
  description: "The newest few News posts, in a row or as boxes, with a link to all the news.",
  schema: newsLatestSchema,
  defaults: { heading: "Latest news", count: 3, tag: "", leaveOut: "", moreLink: "", moreLabel: "All news", showAuthor: false, layout: "row", leaveOutFeatured: false },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "count", label: "How many posts", kind: "number", hint: "From 1 to 12. Boxes show up to this many, as many as make even columns." },
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "row", label: "Row: cover, title and date" },
        { value: "boxes", label: "Boxes: three columns, posts with covers in a column each, the rest stacked; three boxes on phones" },
      ],
    },
    {
      name: "leaveOutFeatured",
      label: "Leave out the post a Hero banner on this Page leads with",
      kind: "checkbox",
      hint: "Phones, where the banner leaves it off, show it here first instead.",
    },
    tagFilterField("posts"),
    leaveOutTagsField("posts"),
    { name: "moreLink", label: "Link to all news", kind: "text", hint: "Optional: the news Page's address, such as /news." },
    { name: "moreLabel", label: "Link text", kind: "text", hint: "Such as All news." },
    AUTHOR_FIELD,
  ],
  async load({ count, tag, leaveOut, leaveOutFeatured }, context) {
    const featured = leaveOutFeatured ? await postFeaturedOnPage(context) : null;
    const { posts } = await liveNews(context.db, context.artistId, {
      now: context.now,
      tag: tag || undefined,
      leaveOut: leftOutTags(leaveOut),
      leaveOutPost: featured?.id,
      limit: count,
    });
    const shown = !featured && (await showSamples(context, "news", posts.length)) ? sampleNewsPosts(count, context.now) : posts;
    return { posts: await listed(shown, context), featured };
  },
  classNames: [
    { selector: ".c-news-latest", description: "The whole strip" },
    { selector: ".c-news-latest__heading", description: "Its heading" },
    { selector: ".c-news-latest--row, .c-news-latest--boxes", description: "Its layout setting" },
    { selector: ".c-news-latest__items", description: "The row of posts (row layout)" },
    { selector: ".c-news-latest__boxes", description: "The columns of boxes (boxes layout)" },
    { selector: ".c-news-latest__column", description: "One column of boxes" },
    { selector: ".c-news-latest__column--featured", description: "The featured post's box, shown on phones only" },
    { selector: ".c-news-latest__item--featured", description: "The featured post in the row layout, shown on phones only" },
    { selector: ".c-news-latest__item--wide-only", description: "A box past the first three, left off phones" },
    { selector: ".c-news-latest__summary", description: "A post's summary (boxes layout)" },
    { selector: ".c-news-latest__item", description: "One post" },
    { selector: ".c-news-latest__cover", description: "A post's cover image" },
    { selector: ".c-news-latest__title", description: "A post's title, linking to it" },
    { selector: ".c-news-latest__date", description: "A post's date, and its author when shown" },
    { selector: ".c-news-latest__author", description: "A post's author (By and the name)" },
    { selector: ".c-news-latest__more", description: "The link to all the news" },
  ],
  css: `.c-news-latest {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-news-latest__heading {
  margin-block-end: var(--bc-space-3);
}
.c-news-latest__items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-news-latest__cover {
  width: 100%;
  aspect-ratio: 3 / 2;
  object-fit: cover;
  border-radius: var(--bc-radius);
  margin-block-end: var(--bc-space-2);
}
.c-news-latest__date {
  color: var(--bc-color-muted-text);
}
.c-news-latest__more {
  margin-block-start: var(--bc-space-3);
}
.c-news-latest__boxes {
  display: grid;
  gap: var(--bc-space-3);
}
.c-news-latest__column {
  display: flex;
  flex-direction: column;
  gap: var(--bc-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.c-news-latest--boxes .c-news-latest__item {
  padding: var(--bc-space-2);
  border: 1px solid color-mix(in srgb, var(--bc-color-text) 40%, transparent);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-news-latest--boxes .c-news-latest__date {
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.c-news-latest--boxes .c-news-latest__summary {
  font-size: 0.875rem;
}
.c-news-latest--boxes .c-news-latest__title {
  margin-block: var(--bc-space-1) var(--bc-space-2);
}
.c-news-latest--boxes .c-news-latest__cover {
  display: block;
  width: auto;
  max-width: 100%;
  height: 14rem;
  aspect-ratio: auto;
  object-fit: contain;
  object-position: left;
  border-radius: 0;
}
.c-news-latest__summary {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}
@media (max-width: 47.99em) {
  .c-news-latest__item--wide-only {
    display: none;
  }
}
@media (min-width: 48em) {
  .c-news-latest__boxes {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
  }
  .c-news-latest__column {
    align-self: stretch;
  }
  .c-news-latest__column .c-news-latest__item {
    flex: 1;
  }
  .c-news-latest__column--featured,
  .c-news-latest__item--featured {
    display: none;
  }
}`,
  render: NewsLatest,
});

/** The post a news Detail layout is showing, if any. */
function shownPost(context: ComponentContext) {
  return context.detail?.type === "news" ? context.detail.post : null;
}

const newsPostHeaderSchema = z.object({
  showDate: z.boolean(),
  showTags: z.boolean(),
  showAuthor: z.boolean().default(true),
  bylineFirst: z.boolean().default(false),
});
type NewsPostHeaderProps = z.infer<typeof newsPostHeaderSchema>;

/** The post's title as the Page's main heading, with its date, author and tags. */
export function NewsPostHeader({ showDate, showTags, showAuthor, bylineFirst, data }: NewsPostHeaderProps & { data: SiteNewsPost | null }) {
  if (!data) return null;
  const byline = <PostByline block="c-news-post-header" publishedAt={data.publishedAt} author={data.author} showDate={showDate} showAuthor={showAuthor} />;
  return (
    <header className={`c-news-post-header${bylineFirst ? " c-news-post-header--byline-first" : ""}`}>
      {bylineFirst ? byline : null}
      <h1>{data.title}</h1>
      {bylineFirst ? null : byline}
      {showTags && data.tags.length > 0 ? (
        <ul className="c-news-post-header__tags" aria-label="Tags">
          {data.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      ) : null}
    </header>
  );
}

export const newsPostHeaderComponent = defineComponent<NewsPostHeaderProps, SiteNewsPost | null>({
  type: "news-post-header",
  name: "News post: title",
  description: "The post's title, with its date, author and tags.",
  detailOf: "news",
  schema: newsPostHeaderSchema,
  defaults: { showDate: true, showTags: true, showAuthor: true, bylineFirst: false },
  fields: [
    { name: "showDate", label: "Show the date", kind: "checkbox" },
    { ...AUTHOR_FIELD, label: "Show the author" },
    { name: "bylineFirst", label: "Put the date and author above the title", kind: "checkbox" },
    { name: "showTags", label: "Show the tags", kind: "checkbox" },
  ],
  load: async (_, context) => shownPost(context),
  classNames: [
    { selector: ".c-news-post-header", description: "The title, date and tags together" },
    { selector: ".c-news-post-header--byline-first", description: "With the date and author above the title" },
    { selector: ".c-news-post-header h1", description: "The post's title" },
    { selector: ".c-news-post-header__date", description: "Its date, and its author when shown" },
    { selector: ".c-news-post-header__author", description: "Its author (By and the name)" },
    { selector: ".c-news-post-header__tags", description: "Its list of tags" },
  ],
  css: `.c-news-post-header {
  max-width: 70ch;
  margin: var(--bc-space-4) auto var(--bc-space-3);
  padding-inline: var(--bc-space-3);
}
.c-news-post-header__date {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}
.c-news-post-header__tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-1);
  margin-block-start: var(--bc-space-2);
  padding: 0;
  list-style: none;
}
.c-news-post-header__tags li {
  padding: 0 var(--bc-space-1);
  border: 1px solid currentColor;
  border-radius: var(--bc-radius);
}`,
  render: NewsPostHeader,
});

const newsPostCoverSchema = z.object({ width: z.enum(["content", "wide", "full", "beside"]) });
type NewsPostCoverProps = z.infer<typeof newsPostCoverSchema>;
const COVER_SIZES = {
  content: "(min-width: 70ch) 70ch, 100vw",
  wide: "(min-width: 1200px) 1200px, 100vw",
  full: "100vw",
  beside: "(min-width: 40em) 50vw, 100vw",
} as const;

/** The post's cover image, described by its alt text from the media library. */
export function NewsPostCover({ width, data }: NewsPostCoverProps & { data: ResolvedMedia | null }) {
  if (!data) return null;
  return (
    <figure className={`c-news-post-cover c-news-post-cover--${width}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={data.src}
        style={focusStyle(data)}
        srcSet={data.srcSet}
        sizes={COVER_SIZES[width]}
        alt={data.alt ?? ""}
        width={data.width ?? undefined}
        height={data.height ?? undefined}
        decoding="async"
      />
    </figure>
  );
}

export const newsPostCoverComponent = defineComponent<NewsPostCoverProps, ResolvedMedia | null>({
  type: "news-post-cover",
  name: "News post: cover image",
  description: "The post's cover image, if it has one.",
  detailOf: "news",
  schema: newsPostCoverSchema,
  defaults: { width: "content" },
  fields: [
    {
      name: "width",
      label: "Width",
      kind: "select",
      options: [
        { value: "content", label: "Text width" },
        { value: "wide", label: "Wide" },
        { value: "full", label: "Full width of the window" },
        { value: "beside", label: "Beside the text, on the right (half the width, from tablets up)" },
      ],
    },
  ],
  async load(_, context) {
    const id = shownPost(context)?.coverImage;
    if (!id) return null;
    const cover = (await loadListMedia(context, [id])).get(id);
    return cover?.kind === "image" ? resolveMedia(cover) : null;
  },
  classNames: [
    { selector: ".c-news-post-cover", description: "The figure holding the cover image" },
    { selector: ".c-news-post-cover--content, .c-news-post-cover--wide, .c-news-post-cover--full, .c-news-post-cover--beside", description: "Its width setting" },
    { selector: ".c-news-post-cover img", description: "The image itself" },
  ],
  css: `.c-news-post-cover {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-news-post-cover--wide {
  max-width: var(--bc-content-width);
}
.c-news-post-cover--full {
  max-width: none;
  padding-inline: 0;
}
.c-news-post-cover img {
  width: 100%;
  height: auto;
  border-radius: var(--bc-radius);
}
.c-news-post-cover--full img {
  border-radius: 0;
}
/* Beside: floated right in the content column, so the post's text runs down its left. */
@media (min-width: 40em) {
  .c-news-post-cover--beside {
    float: right;
    width: calc(min(100%, var(--bc-content-width)) / 2);
    margin: 0 max(var(--bc-space-3), calc((100% - var(--bc-content-width)) / 2 + var(--bc-space-3))) var(--bc-space-3) var(--bc-space-3);
    padding: 0;
  }
}`,
  render: NewsPostCover,
});

const newsPostBodySchema = z.object({ showSummary: z.boolean() });
type NewsPostBodyProps = z.infer<typeof newsPostBodySchema>;

/** The post's text, optionally led by its summary. */
export function NewsPostBody({ showSummary, data, media }: NewsPostBodyProps & { data: SiteNewsPost | null; media?: MediaLookup }) {
  if (!data) return null;
  return (
    <div className="c-news-post-body">
      {showSummary && data.summary ? <p className="c-news-post-body__summary">{data.summary}</p> : null}
      {/* The post's title is the Page's h1, so headings in its text start at h2. */}
      <RichTextBlocks blocks={data.body.map((b) => (b.type === "heading" && b.level === 1 ? { ...b, level: 2 } : b))} media={media} />
    </div>
  );
}

export const newsPostBodyComponent = defineComponent<NewsPostBodyProps, SiteNewsPost | null>({
  type: "news-post-body",
  name: "News post: text",
  description: "The post's text.",
  detailOf: "news",
  schema: newsPostBodySchema,
  defaults: { showSummary: false },
  fields: [{ name: "showSummary", label: "Start with the summary", kind: "checkbox" }],
  load: async (_, context) => shownPost(context),
  classNames: [
    { selector: ".c-news-post-body", description: "The post's text" },
    { selector: ".c-news-post-body__summary", description: "Its summary, when shown first" },
    { selector: ".c-news-post-body :is(h1, h2, h3, h4, h5, h6)", description: "Headings in the text" },
    { selector: ".c-news-post-body p", description: "Paragraphs in the text" },
  ],
  css: `.c-news-post-body {
  max-width: 70ch;
  margin-inline: auto;
  padding: var(--bc-space-3);
}
.c-news-post-body > * + * {
  margin-block-start: var(--bc-space-2);
}
.c-news-post-body > :is(h1, h2, h3, h4, h5, h6) {
  margin-block-start: var(--bc-space-4);
}
.c-news-post-body__summary {
  font-weight: 700;
}
/* Ends below a cover set beside the text. */
.c-news-post-body::after {
  content: "";
  display: block;
  clear: both;
}`,
  render: NewsPostBody,
});
