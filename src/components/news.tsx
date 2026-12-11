import { z } from "zod";
import { formatSiteDate, isoSiteDate } from "../content/dates";
import { liveNews, type SiteNewsPost } from "../content/news-public";
import { fillUrlPattern } from "../content/url-pattern";
import { loadArtistMedia } from "../media/media";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { resolveMedia, type ResolvedMedia } from "./media";
import { leaveOutTagsField, leaveOutTagsSchema, leftOutTags, tagFilterField, tagFilterSchema } from "./list-filter";
import { detailPatternFor } from "./detail-links";
import { Pager, pageWindow, type PagedData } from "./paging";
import { RichTextBlocks } from "./rich-text";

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

/** Posts ready to list: each with its address on this Site and its cover image, if it has them. */
async function listed(posts: SiteNewsPost[], context: ComponentContext): Promise<ListedPost[]> {
  const covers = await loadArtistMedia(
    context.db,
    context.artistId,
    posts.map((p) => p.coverImage).filter((id): id is string => !!id),
  );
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
function PostByline({ block, publishedAt, author, showDate = true, showAuthor }: { block: string; publishedAt: Date; author: string; showDate?: boolean; showAuthor: boolean }) {
  const byline = showAuthor && author ? `By ${author}` : "";
  if (!showDate && !byline) return null;
  return (
    <p className={`${block}__date`}>
      {showDate ? <time dateTime={isoSiteDate(publishedAt)}>{formatSiteDate(publishedAt)}</time> : null}
      {showDate && byline ? " · " : null}
      {byline ? <span className={`${block}__author`}>{byline}</span> : null}
    </p>
  );
}

/**
 * One post in a list. `block` is the list Component's class name, so each
 * keeps to its own class names. The cover is decorative here: the linked
 * title beside it says what the post is.
 */
function ListedPostItem({ post, block, headingLevel, showSummary, showCover, showAuthor }: {
  post: ListedPost;
  block: string;
  headingLevel: 2 | 3;
  showSummary: boolean;
  showCover: boolean;
  showAuthor: boolean;
}) {
  const Heading = `h${headingLevel}` as const;
  return (
    <li className={`${block}__item`}>
      <article>
        {showCover && post.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={`${block}__cover`}
            src={post.cover.src}
            srcSet={post.cover.srcSet}
            sizes="(min-width: 40rem) 20rem, 100vw"
            alt=""
            width={post.cover.width ?? undefined}
            height={post.cover.height ?? undefined}
            loading="lazy"
            decoding="async"
          />
        ) : null}
        <Heading className={`${block}__title`}>{post.href ? <a href={post.href}>{post.title}</a> : post.title}</Heading>
        <PostByline block={block} publishedAt={post.publishedAt} author={post.author} showAuthor={showAuthor} />
        {showSummary && post.summary ? <p className={`${block}__summary`}>{post.summary}</p> : null}
      </article>
    </li>
  );
}

const AUTHOR_FIELD = { name: "showAuthor", label: "Show authors", kind: "checkbox", hint: "As By and the name after the date, for posts given an author." } as const;

const LIST_LAYOUTS = [
  { value: "list", label: "List: title, date and summary" },
  { value: "cards", label: "Cards: cover image, title, date and summary" },
  { value: "headlines", label: "Headlines: title and date only" },
] as const;

const newsListSchema = z.object({
  heading: z.string().trim().max(200),
  pageSize: z.number().int().min(1).max(50),
  tag: tagFilterSchema,
  leaveOut: leaveOutTagsSchema,
  layout: z.enum(["list", "cards", "headlines"]),
  showAuthor: z.boolean().default(true),
});
type NewsListProps = z.infer<typeof newsListSchema>;
type NewsListData = PagedData & { posts: ListedPost[]; basePath: string };

/** The paged news list: the Artist's live News posts, newest first, a page at a time at stable addresses. */
export function NewsList({ heading, layout, showAuthor, data }: NewsListProps & { data: NewsListData }) {
  const { posts, paging, basePath } = data;
  return (
    <section className={`c-news-list c-news-list--${layout}`} aria-label={heading ? undefined : "News"}>
      {heading ? <h2 className="c-news-list__heading">{heading}</h2> : null}
      {posts.length === 0 ? (
        <p className="c-news-list__empty">No news yet.</p>
      ) : (
        <ul className="c-news-list__items">
          {posts.map((post) => (
            <ListedPostItem
              key={post.id}
              post={post}
              block="c-news-list"
              headingLevel={heading ? 3 : 2}
              showSummary={layout !== "headlines"}
              showCover={layout === "cards"}
              showAuthor={showAuthor}
            />
          ))}
        </ul>
      )}
      <Pager
        basePath={basePath}
        pageNumber={paging.pageNumber}
        pageCount={paging.pageCount}
        label={heading ? `${heading}: pages` : "News pages"}
      />
    </section>
  );
}

export const newsListComponent = defineComponent<NewsListProps, NewsListData>({
  type: "news-list",
  name: "Paged news list",
  description: "The Artist's News posts, newest first, a page at a time.",
  schema: newsListSchema,
  defaults: { heading: "", pageSize: 10, tag: "", leaveOut: "", layout: "list", showAuthor: true },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional, such as News." },
    { name: "pageSize", label: "Posts per page", kind: "number", hint: "From 1 to 50." },
    tagFilterField("posts"),
    leaveOutTagsField("posts"),
    { name: "layout", label: "Layout", kind: "select", options: [...LIST_LAYOUTS] },
    AUTHOR_FIELD,
  ],
  async load({ pageSize, tag, leaveOut }, context) {
    const { offset, limit } = pageWindow(0, pageSize, context.pageNumber);
    const { posts, total } = await liveNews(context.db, context.artistId, { now: context.now, tag: tag || undefined, leaveOut: leftOutTags(leaveOut), limit, offset });
    const { pageCount } = pageWindow(total, pageSize, context.pageNumber);
    return { posts: await listed(posts, context), paging: { pageNumber: context.pageNumber, pageCount }, basePath: context.basePath };
  },
  classNames: [
    { selector: ".c-news-list", description: "The whole list, with its heading and page links" },
    { selector: ".c-news-list--list, .c-news-list--cards, .c-news-list--headlines", description: "Its layout setting" },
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
.c-news-list--cards {
  max-width: var(--bc-content-width);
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

const moreLink = z
  .string()
  .trim()
  .max(200)
  .refine((v) => v === "" || /^\/(?!\/)/.test(v) || /^https:\/\//.test(v), "A path on the Site, such as /news, or an https address");

const newsLatestSchema = z.object({
  heading: z.string().trim().max(200),
  count: z.number().int().min(1).max(12),
  tag: tagFilterSchema,
  leaveOut: leaveOutTagsSchema,
  moreLink,
  moreLabel: z.string().trim().max(60),
  // Off: a home page's strip of headlines rarely names authors (the old Undertones home page didn't).
  showAuthor: z.boolean().default(false),
});
type NewsLatestProps = z.infer<typeof newsLatestSchema>;
type NewsLatestData = { posts: ListedPost[] };

/** The latest news strip: the newest few posts, with a link to all the news. */
export function NewsLatest({ heading, moreLink, moreLabel, showAuthor, data }: NewsLatestProps & { data: NewsLatestData }) {
  if (data.posts.length === 0) return null;
  return (
    <section className="c-news-latest" aria-label={heading ? undefined : "Latest news"}>
      {heading ? <h2 className="c-news-latest__heading">{heading}</h2> : null}
      <ul className="c-news-latest__items">
        {data.posts.map((post) => (
          <ListedPostItem key={post.id} post={post} block="c-news-latest" headingLevel={heading ? 3 : 2} showSummary={false} showCover showAuthor={showAuthor} />
        ))}
      </ul>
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
  description: "The newest few News posts, with a link to all the news.",
  schema: newsLatestSchema,
  defaults: { heading: "Latest news", count: 3, tag: "", leaveOut: "", moreLink: "", moreLabel: "All news", showAuthor: false },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "count", label: "How many posts", kind: "number", hint: "From 1 to 12." },
    tagFilterField("posts"),
    leaveOutTagsField("posts"),
    { name: "moreLink", label: "Link to all news", kind: "text", hint: "Optional: the news Page's address, such as /news." },
    { name: "moreLabel", label: "Link text", kind: "text", hint: "Such as All news." },
    AUTHOR_FIELD,
  ],
  async load({ count, tag, leaveOut }, context) {
    const { posts } = await liveNews(context.db, context.artistId, { now: context.now, tag: tag || undefined, leaveOut: leftOutTags(leaveOut), limit: count });
    return { posts: await listed(posts, context) };
  },
  classNames: [
    { selector: ".c-news-latest", description: "The whole strip" },
    { selector: ".c-news-latest__heading", description: "Its heading" },
    { selector: ".c-news-latest__items", description: "The row of posts" },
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
}`,
  render: NewsLatest,
});

/** The post a news Detail layout is showing, if any. */
function shownPost(context: ComponentContext) {
  return context.detail?.type === "news" ? context.detail.post : null;
}

const newsPostHeaderSchema = z.object({ showDate: z.boolean(), showTags: z.boolean(), showAuthor: z.boolean().default(true) });
type NewsPostHeaderProps = z.infer<typeof newsPostHeaderSchema>;

/** The post's title as the Page's main heading, with its date, author and tags. */
export function NewsPostHeader({ showDate, showTags, showAuthor, data }: NewsPostHeaderProps & { data: SiteNewsPost | null }) {
  if (!data) return null;
  return (
    <header className="c-news-post-header">
      <h1>{data.title}</h1>
      <PostByline block="c-news-post-header" publishedAt={data.publishedAt} author={data.author} showDate={showDate} showAuthor={showAuthor} />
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
  defaults: { showDate: true, showTags: true, showAuthor: true },
  fields: [
    { name: "showDate", label: "Show the date", kind: "checkbox" },
    { ...AUTHOR_FIELD, label: "Show the author" },
    { name: "showTags", label: "Show the tags", kind: "checkbox" },
  ],
  load: async (_, context) => shownPost(context),
  classNames: [
    { selector: ".c-news-post-header", description: "The title, date and tags together" },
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

const newsPostCoverSchema = z.object({ width: z.enum(["content", "wide", "full"]) });
type NewsPostCoverProps = z.infer<typeof newsPostCoverSchema>;
const COVER_SIZES = { content: "(min-width: 70ch) 70ch, 100vw", wide: "(min-width: 1200px) 1200px, 100vw", full: "100vw" } as const;

/** The post's cover image, described by its alt text from the media library. */
export function NewsPostCover({ width, data }: NewsPostCoverProps & { data: ResolvedMedia | null }) {
  if (!data) return null;
  return (
    <figure className={`c-news-post-cover c-news-post-cover--${width}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={data.src}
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
      ],
    },
  ],
  async load(_, context) {
    const id = shownPost(context)?.coverImage;
    if (!id) return null;
    const cover = (await loadArtistMedia(context.db, context.artistId, [id])).get(id);
    return cover?.kind === "image" ? resolveMedia(cover) : null;
  },
  classNames: [
    { selector: ".c-news-post-cover", description: "The figure holding the cover image" },
    { selector: ".c-news-post-cover--content, .c-news-post-cover--wide, .c-news-post-cover--full", description: "Its width setting" },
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
}`,
  render: NewsPostCover,
});

const newsPostBodySchema = z.object({ showSummary: z.boolean() });
type NewsPostBodyProps = z.infer<typeof newsPostBodySchema>;

/** The post's text, optionally led by its summary. */
export function NewsPostBody({ showSummary, data }: NewsPostBodyProps & { data: SiteNewsPost | null }) {
  if (!data) return null;
  return (
    <div className="c-news-post-body">
      {showSummary && data.summary ? <p className="c-news-post-body__summary">{data.summary}</p> : null}
      {/* The post's title is the Page's h1, so headings in its text start at h2. */}
      <RichTextBlocks blocks={data.body.map((b) => (b.type === "heading" && b.level === 1 ? { ...b, level: 2 } : b))} />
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
}`,
  render: NewsPostBody,
});
