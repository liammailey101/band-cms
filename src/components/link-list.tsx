import { clickPing, type ClickAction } from "../analytics/actions";
import { z } from "zod";
import { siteArtistProfile } from "../content/sample-artist";
import { sampleGigs, sampleNewsPosts, showSamples } from "../content/sample-content";
import { isoSiteDate, middayOf, formatSiteDay } from "../content/dates";
import { gigName } from "../content/gig-names";
import { upcomingGigs } from "../content/gigs-public";
import { liveNews } from "../content/news-public";
import { EXAMPLE_RELEASE, latestRelease, nextRelease } from "../content/releases-public";
import { fillUrlPattern } from "../content/url-pattern";
import type { ArtistLink } from "../db/schema";
import { defineComponent } from "./definition";
import { detailPatternFor } from "./detail-links";
import { listenLink } from "./releases";
import { SocialIconList } from "./site-chrome";
import { LINK_LINES_HINT, parseLinkLines } from "./site-links";

/**
 * The Link list (CONTEXT.md: Link-in-bio page): one column of big links that
 * keep themselves up to date, for a phone-sized Page an Artist links to from
 * its Instagram and TikTok bios. The latest Release to listen to, the next
 * Gigs, the newest News posts, then links the Designer types, and the
 * Artist's social icons.
 */

const linkListSchema = z.object({
  heading: z.string().trim().max(200),
  headingLevel: z.enum(["h1", "h2"]),
  intro: z.string().trim().max(500),
  showRelease: z.boolean(),
  gigs: z.number().int().min(0).max(10),
  news: z.number().int().min(0).max(5),
  links: z
    .string()
    .max(4000)
    .refine((text) => parseLinkLines(text) !== null, "Each line needs a label, a | and an address."),
  showSocial: z.boolean(),
});
type LinkListProps = z.infer<typeof linkListSchema>;

/** One link of the list: what it says, and a smaller line under it saying what it is. */
/** `count`: the click Site analytics counts when it is followed (#190). */
export type ListLink = { label: string; detail: string; href: string; count?: ClickAction };
type LinkListData = { name: string; links: ListLink[]; social: ArtistLink[] };

export function LinkList({ heading, headingLevel, intro, links, showSocial, data }: LinkListProps & { data: LinkListData }) {
  const Heading = headingLevel;
  const title = heading.replaceAll("{name}", data.name).trim();
  const typed = parseLinkLines(links) ?? [];
  const all: ListLink[] = [...data.links, ...typed.map((link) => ({ label: link.label, detail: "", href: link.href }))];
  if (!title && !intro && all.length === 0 && (!showSocial || data.social.length === 0)) return null;
  return (
    <section className="c-link-list" aria-label={title ? undefined : "Links"}>
      {title ? <Heading className="c-link-list__heading">{title}</Heading> : null}
      {intro ? <p className="c-link-list__intro">{intro}</p> : null}
      {all.length > 0 ? (
        <ul className="c-link-list__items">
          {all.map((link, i) => (
            <li key={i}>
              <a className="c-link-list__link" href={link.href} ping={link.count ? clickPing(link.count) : undefined}>
                <span className="c-link-list__label">{link.label}</span>
                {link.detail ? <span className="c-link-list__detail">{link.detail}</span> : null}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {showSocial ? <SocialIconList links={data.social} label={title ? `${title} elsewhere` : "Follow"} block="c-link-list__social" /> : null}
    </section>
  );
}

export const linkListComponent = defineComponent<LinkListProps, LinkListData>({
  type: "link-list",
  name: "Link list",
  description:
    "A column of big links for a Link-in-bio page that keeps itself up to date: the latest Release to listen to, the next Gigs, the newest news, your own links and the social icons.",
  schema: linkListSchema,
  defaults: { heading: "{name}", headingLevel: "h2", intro: "", showRelease: true, gigs: 3, news: 1, links: "", showSocial: true },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional. {name} becomes the Artist's name." },
    {
      name: "headingLevel",
      label: "Heading level",
      kind: "select",
      options: [
        { value: "h1", label: "Main heading (the Page has no other)" },
        { value: "h2", label: "Section heading" },
      ],
    },
    { name: "intro", label: "Short line under the heading", kind: "text", hint: "Optional, such as New album out now." },
    { name: "showRelease", label: "Link to the latest Release (or the next one coming)", kind: "checkbox" },
    { name: "gigs", label: "Next Gigs to link to", kind: "number", hint: "From 0 to 10. Tickets where a Gig has them." },
    { name: "news", label: "Newest News posts to link to", kind: "number", hint: "From 0 to 5." },
    { name: "links", label: "Your own links", kind: "textarea", hint: `Optional, shown after the others. ${LINK_LINES_HINT}` },
    { name: "showSocial", label: "Show social and supporter links as icons", kind: "checkbox" },
  ],
  async load(props, context) {
    const day = isoSiteDate(context.now);
    const [profile, liveRelease, liveGigs, liveNewsPosts] = await Promise.all([
      siteArtistProfile(context),
      props.showRelease ? nextRelease(context.db, context.artistId, day).then((next) => next ?? latestRelease(context.db, context.artistId, day)) : null,
      props.gigs > 0 ? upcomingGigs(context.db, context.artistId, day, props.gigs, { goingAhead: true }) : [],
      props.news > 0 ? liveNews(context.db, context.artistId, { now: context.now, limit: props.news }).then((found) => found.posts) : [],
    ]);
    // In a preview, while the Artist has nothing of a type live, Sample content stands in for it.
    const release = liveRelease ?? (props.showRelease && (await showSamples(context, "release", 0)) ? EXAMPLE_RELEASE(day) : null);
    const gigs = liveGigs.length > 0 ? liveGigs : (await showSamples(context, "gig", 0)) ? sampleGigs(props.gigs, context.now) : [];
    const news = liveNewsPosts.length > 0 ? liveNewsPosts : (await showSamples(context, "news", 0)) ? sampleNewsPosts(props.news, context.now) : [];
    const links: ListLink[] = [];
    if (release) {
      const upcoming = release.releaseDate > day;
      const releasePattern = context.detailPatterns.release;
      const page = releasePattern ? fillUrlPattern(releasePattern, { slug: release.slug, date: middayOf(release.releaseDate) }) : null;
      const listen = upcoming ? null : listenLink(release);
      const href = (upcoming ? release.preSaveLink : listen) ?? page;
      if (href) links.push({ label: release.title, detail: upcoming ? `Pre-save, out ${formatSiteDay(release.releaseDate)}` : "Listen now", href, count: listen ? "listen-click" : undefined });
    }
    const gigPattern = context.detailPatterns.gig;
    for (const gig of gigs) {
      const page = gigPattern ? fillUrlPattern(gigPattern, { slug: gig.slug, date: middayOf(gig.date) }) : null;
      const href = gig.ticketUrl ?? page;
      if (href) links.push({ label: gigName(gig), detail: `${formatSiteDay(gig.date)}${gig.ticketUrl ? ", tickets" : ""}`, href, count: gig.ticketUrl ? "ticket-click" : undefined });
    }
    for (const post of news) {
      const pattern = detailPatternFor(context, "news", post.tags);
      if (pattern) links.push({ label: post.title, detail: "News", href: fillUrlPattern(pattern, { slug: post.slug, date: post.publishedAt }) });
    }
    return {
      name: profile?.name ?? "",
      links,
      social: props.showSocial && profile ? [...profile.socialLinks, ...profile.supporterLinks] : [],
    };
  },
  classNames: [
    { selector: ".c-link-list", description: "Link list: the whole column" },
    { selector: ".c-link-list__heading", description: "Link list: its heading" },
    { selector: ".c-link-list__intro", description: "Link list: the short line under the heading" },
    { selector: ".c-link-list__items", description: "Link list: the list of links" },
    { selector: ".c-link-list__link", description: "Link list: one link, as a big button" },
    { selector: ".c-link-list__label", description: "Link list: what a link says" },
    { selector: ".c-link-list__detail", description: "Link list: the smaller line under a link (Listen now, a Gig's date...)" },
    { selector: ".c-link-list__social", description: "Link list: the row of social icons" },
    { selector: ".c-link-list__social__link", description: "Link list: one social icon's link (at least 44px square)" },
    { selector: ".c-link-list__social__icon", description: "Link list: a social icon itself (coloured with currentColor)" },
  ],
  css: `.c-link-list {
  display: grid;
  gap: var(--bc-space-3);
  justify-items: center;
  max-width: 36rem;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
  text-align: center;
}
.c-link-list__heading {
  margin: 0;
}
.c-link-list__intro {
  margin: 0;
  color: var(--bc-color-muted-text);
}
.c-link-list__items {
  display: grid;
  gap: var(--bc-space-2);
  width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}
.c-link-list__link {
  display: grid;
  gap: 0.125rem;
  min-height: 44px;
  padding: var(--bc-space-2) var(--bc-space-3);
  border: 2px solid var(--bc-button-border);
  border-radius: var(--bc-radius);
  background: var(--bc-button-background);
  color: var(--bc-button-text);
  font-weight: 700;
  text-decoration: none;
}
.c-link-list__link:hover .c-link-list__label {
  text-decoration: underline;
}
.c-link-list__detail {
  font-size: 0.875rem;
  font-weight: 400;
}
.c-link-list__social {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--bc-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.c-link-list__social__link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  color: inherit;
}
.c-link-list__social__icon {
  width: 24px;
  height: 24px;
  fill: currentColor;
}`,
  render: LinkList,
});
