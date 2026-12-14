import { randomUUID } from "node:crypto";
import { z } from "zod";
import { siteHasPlus } from "../billing/plus-check";
import { formatSiteDate } from "../content/dates";
import { feedPostsOf, FEED_KEEP, type FeedPost } from "../social/feed-posts";
import { defineComponent } from "./definition";
import { SAMPLE_PICTURE_SRC } from "./media";
import { samplePictureId } from "../content/example-item";

/**
 * The Social feed (CONTEXT.md: Social feed): the Artist's recent Instagram
 * posts as a grid or a row, each linking to the post on Instagram. Images
 * are the Site's own copies (src/social/feed.ts), so nothing loads from
 * Instagram and the cookie banner is unchanged. A Plus feature: on a
 * Standard Site it shows nothing, with a note in previews. Previews with no
 * posts show Sample content (CONTEXT.md): grey pictures linking nowhere.
 */

/** Made-up posts for previews: never stored, never shown live. */
export function sampleFeedPosts(count: number, now: Date): FeedPost[] {
  return Array.from({ length: count }, (_, i) => ({
    id: samplePictureId(i),
    caption: `Sample post ${i + 1}: lorem ipsum dolor sit amet`,
    mediaType: i === 1 ? "VIDEO" : "IMAGE",
    permalink: "#sample-post",
    postedAt: new Date(now.getTime() - (i + 1) * 86_400_000),
    width: 1080,
    height: 1080,
  }));
}

const schema = z.object({
  heading: z.string().max(200),
  layout: z.enum(["grid", "row"]),
  count: z.number().int().min(1).max(FEED_KEEP),
});
type Props = z.infer<typeof schema>;
type Data = { plus: boolean; posts: FeedPost[]; samples: boolean };

/** Where the Site serves a copied post's image. */
export const feedImageUrl = (postId: string) => `/_social-feed/${postId}`;

/** A post's alt text: the start of its caption, or a plain description when it has none. */
export function feedAltText(post: Pick<FeedPost, "caption" | "mediaType" | "postedAt">) {
  const firstLine = post.caption.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
  const words = firstLine.length > 120 ? `${firstLine.slice(0, 119).trimEnd()}…` : firstLine;
  const kind = post.mediaType === "VIDEO" ? "Instagram video" : "Instagram post";
  return words ? `${kind}: ${words}` : `${kind} from ${formatSiteDate(post.postedAt)}`;
}

/** The feed as visitors see it (or, in previews with no posts, Sample posts under a note). */
export function SocialFeed({ heading, layout, data }: Props & { data: Data }) {
  if (data.posts.length === 0) return null;
  const id = `c-social-feed-${randomUUID().slice(0, 8)}`;
  return (
    <section className={`c-social-feed c-social-feed--${layout}`} aria-labelledby={heading ? `${id}-heading` : undefined} aria-label={heading ? undefined : "Instagram posts"}>
      {data.samples ? (
        <p className="c-social-feed__note">
          {data.plus
            ? "Sample posts, shown in previews only. The Social feed shows the Artist's recent Instagram posts once its Instagram account is connected and its posts are copied (every few hours)."
            : "Sample posts, shown in previews only. The Social feed needs this Site to be on the Plus Plan: visitors see nothing here until it is."}
        </p>
      ) : null}
      {heading ? (
        <h2 id={`${id}-heading`} className="c-social-feed__heading">
          {heading}
        </h2>
      ) : null}
      <ul className="c-social-feed__items">
        {data.posts.map((post) => (
          <li key={post.id} className="c-social-feed__item">
            <a className="c-social-feed__link" href={post.permalink}>
              <img className="c-social-feed__image" src={data.samples ? SAMPLE_PICTURE_SRC : feedImageUrl(post.id)} alt={`${feedAltText(post)}${data.samples ? " (sample)" : " (opens Instagram)"}`} width={post.width} height={post.height} loading="lazy" decoding="async" />
              {post.mediaType === "VIDEO" ? (
                <span className="c-social-feed__video" aria-hidden="true">
                  Video
                </span>
              ) : null}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const socialFeedComponent = defineComponent<Props, Data>({
  type: "social-feed",
  name: "Social feed",
  description: "The Artist's recent Instagram posts, as a grid or a row, each linking to Instagram. Plus Plan only.",
  schema,
  defaults: { heading: "On Instagram", layout: "grid", count: 6 },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "grid", label: "Grid: three across, two on phones" },
        { value: "row", label: "Row: one line that scrolls sideways" },
      ],
    },
    { name: "count", label: "How many posts", kind: "number", hint: `From 1 to ${FEED_KEEP}.` },
  ],
  async load({ count }, context) {
    const plus = await siteHasPlus(context.db, context.siteId);
    const posts = plus ? await feedPostsOf(context.db, context.artistId, count) : [];
    if (posts.length === 0 && context.isPreview) return { plus, posts: sampleFeedPosts(count, context.now), samples: true };
    return { plus, posts, samples: false };
  },
  classNames: [
    { selector: ".c-social-feed", description: "The whole feed" },
    { selector: ".c-social-feed--grid", description: "The grid layout" },
    { selector: ".c-social-feed--row", description: "The row layout" },
    { selector: ".c-social-feed__heading", description: "Its heading" },
    { selector: ".c-social-feed__items", description: "The list of posts" },
    { selector: ".c-social-feed__item", description: "One post" },
    { selector: ".c-social-feed__link", description: "A post's link to Instagram" },
    { selector: ".c-social-feed__image", description: "A post's image" },
    { selector: ".c-social-feed__video", description: "The mark on a video's cover image" },
    { selector: ".c-social-feed__note", description: "The note above Sample posts in previews" },
  ],
  css: `.c-social-feed {
  max-width: var(--bc-content-width);
  margin-inline: auto;
}
.c-social-feed__heading {
  font-family: var(--bc-font-heading);
  margin-block-end: var(--bc-space-3);
}
.c-social-feed__items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--bc-space-2);
}
.c-social-feed--grid .c-social-feed__items {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
@media (min-width: 48rem) {
  .c-social-feed--grid .c-social-feed__items {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.c-social-feed--row .c-social-feed__items {
  grid-auto-flow: column;
  grid-auto-columns: minmax(12rem, 1fr);
  overflow-x: auto;
}
.c-social-feed__link {
  position: relative;
  display: block;
  aspect-ratio: 1;
  overflow: hidden;
}
.c-social-feed__link:focus-visible {
  /* Inside the image, so the row layout's scrolling box doesn't clip it. */
  outline: 3px solid var(--bc-color-link);
  outline-offset: -3px;
}
.c-social-feed__image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.c-social-feed__video {
  position: absolute;
  inset-block-start: var(--bc-space-1);
  inset-inline-end: var(--bc-space-1);
  padding: 0.1em 0.5em;
  background: var(--bc-color-text);
  color: var(--bc-color-background);
  font-size: 0.8em;
}
.c-social-feed__note {
  padding: var(--bc-space-3);
  border: 1px dashed currentColor;
}`,
  render: SocialFeed,
});
