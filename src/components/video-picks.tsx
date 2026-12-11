import { z } from "zod";
import { formatSiteDate, middayOf } from "../content/dates";
import { badPickLines, liveGalleryVideos, pickVideos, type PickableVideo } from "../content/video-picks";
import { EMBED_SOURCE_NAMES, embedUrl, watchUrl } from "../content/video-links";
import { defineComponent } from "./definition";
import { videoThumbnailUrl } from "./media";
import { PlayerConsent, playerConsent, playerConsentClassNames, playerConsentCss, type PlayerConsentData } from "./player-consent";
import { moreLinkSchema } from "./site-links";
import { VideoPicksPlayer } from "./video-picks-player";

/**
 * Picked videos (CONTEXT.md): single YouTube and Vimeo videos from any of
 * the Artist's published Video galleries, in the order Editors pick them,
 * else the newest few. Each shows as a poster that plays the video in a
 * pop-up player (src/components/video-picks-player.tsx). Posters of YouTube
 * videos come from the Site itself (src/sites/video-thumbnail-route.ts), so
 * nothing loads from YouTube or Vimeo until the visitor plays a video.
 */

const MAX_PICKS = 12;

const schema = z.object({
  heading: z.string().trim().max(200),
  picks: z
    .string()
    .max(4000)
    .refine((v) => badPickLines(v).length === 0, "Each line must be a YouTube or Vimeo link")
    .refine((v) => v.split("\n").filter((line) => line.trim()).length <= MAX_PICKS, `Pick up to ${MAX_PICKS} videos`),
  count: z.number().int().min(1).max(MAX_PICKS),
  showDates: z.boolean(),
  showDescriptions: z.boolean(),
  moreLink: moreLinkSchema,
  moreLabel: z.string().trim().max(60),
});
type Props = z.infer<typeof schema>;

type ShownVideo = PickableVideo & { service: string; watch: string; embed: string; poster: string | null };
type Data = { videos: ShownVideo[]; consent: PlayerConsentData };

export function VideoPicks({ heading, showDates, showDescriptions, moreLink, moreLabel, data }: Props & { data: Data }) {
  if (data.videos.length === 0) return null;
  const Title = heading ? ("h3" as const) : ("h2" as const);
  return (
    <section className="c-video-picks" aria-label={heading ? undefined : "Videos"}>
      {heading || moreLink ? (
        <div className="c-video-picks__head">
          {heading ? <h2 className="c-video-picks__heading">{heading}</h2> : null}
          {moreLink ? (
            <a className="c-video-picks__more" href={moreLink}>
              {moreLabel || "All videos"}
              <span aria-hidden="true"> →</span>
            </a>
          ) : null}
        </div>
      ) : null}
      <VideoPicksPlayer
        videos={data.videos.map((video) => ({ title: video.title, service: video.service, embed: video.embed }))}
        consentBoxes={
          data.consent.allowed
            ? null
            : data.videos.map((video) => (
                <PlayerConsent key={`${video.source}:${video.ref}`} block="c-video-picks" service={video.service} title={video.title} returnPath={data.consent.returnPath} />
              ))
        }
      >
        <ul className="c-video-picks__items">
          {data.videos.map((video, i) => (
            <li key={`${video.source}:${video.ref}`} className="c-video-picks__item">
              <a className="c-video-picks__poster" href={video.watch} data-video={i}>
                {video.poster ? (
                  // Decorative: the link's text names the video.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="c-video-picks__image" src={video.poster} alt="" width={480} height={270} loading="lazy" decoding="async" />
                ) : null}
                <span className="c-video-picks__play" aria-hidden="true" />
                <span className="bc-visually-hidden">{`Play ${video.title} (${video.service} video)`}</span>
              </a>
              <Title className="c-video-picks__title">{video.title}</Title>
              {showDates && video.date ? (
                <p className="c-video-picks__date">
                  <time dateTime={video.date}>{formatSiteDate(middayOf(video.date))}</time>
                </p>
              ) : null}
              {showDescriptions && video.description ? <p className="c-video-picks__description">{video.description}</p> : null}
            </li>
          ))}
        </ul>
      </VideoPicksPlayer>
    </section>
  );
}

export const videoPicksComponent = defineComponent<Props, Data>({
  type: "video-picks",
  name: "Picked videos",
  description: "Single videos picked from any of the Artist's Video galleries, else the newest few, as posters that play in a pop-up player.",
  schema,
  defaults: { heading: "Videos", picks: "", count: 3, showDates: true, showDescriptions: true, moreLink: "", moreLabel: "All videos" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    {
      name: "picks",
      label: "Picked videos",
      kind: "textarea",
      hint: `Optional. Up to ${MAX_PICKS} YouTube or Vimeo links, one a line, in the order to show them; all of them show. Each must be in a published Video gallery. With none, the newest videos show.`,
    },
    { name: "count", label: "How many of the newest videos", kind: "number", hint: `From 1 to ${MAX_PICKS}. Shown when no videos are picked.` },
    { name: "showDates", label: "Show dates", kind: "checkbox", hint: "Of videos given one." },
    { name: "showDescriptions", label: "Show descriptions", kind: "checkbox" },
    { name: "moreLink", label: "Link to all videos", kind: "text", hint: "Optional: the videos Page's address, such as /videos." },
    { name: "moreLabel", label: "Link text", kind: "text" },
  ],
  async load({ picks, count }, context) {
    const videos = pickVideos(await liveGalleryVideos(context.db, context.artistId), picks, count);
    return {
      videos: videos.map((video) => ({
        ...video,
        service: EMBED_SOURCE_NAMES[video.source],
        watch: watchUrl(video),
        embed: embedUrl(video, { autoplay: true }),
        poster: video.source === "youtube" ? videoThumbnailUrl(video.ref) : null,
      })),
      consent: playerConsent(context),
    };
  },
  classNames: [
    { selector: ".c-video-picks", description: "Picked videos: the whole section" },
    { selector: ".c-video-picks__head", description: "Picked videos: the heading with the link to all videos" },
    { selector: ".c-video-picks__heading", description: "Picked videos: its heading" },
    { selector: ".c-video-picks__more", description: "Picked videos: the link to all videos" },
    { selector: ".c-video-picks__items", description: "Picked videos: the grid of videos" },
    { selector: ".c-video-picks__item", description: "Picked videos: one video, with its title, date and description" },
    { selector: ".c-video-picks__poster", description: "Picked videos: the 16:9 poster that plays the video" },
    { selector: ".c-video-picks__image", description: "Picked videos: the poster's still (YouTube videos)" },
    { selector: ".c-video-picks__play", description: "Picked videos: the round play mark on the poster" },
    { selector: ".c-video-picks__title", description: "Picked videos: a video's title" },
    { selector: ".c-video-picks__date", description: "Picked videos: a video's date" },
    { selector: ".c-video-picks__description", description: "Picked videos: a video's description" },
    { selector: ".c-video-picks__dialog", description: "Picked videos: the pop-up player" },
    { selector: ".c-video-picks__dialog-body", description: "Picked videos: the pop-up's player and Close button" },
    { selector: ".c-video-picks__frame", description: "Picked videos: the 16:9 box holding the player" },
    { selector: ".c-video-picks__player", description: "Picked videos: the YouTube or Vimeo player" },
    { selector: ".c-video-picks__close", description: "Picked videos: the pop-up's Close button" },
    ...playerConsentClassNames("c-video-picks", "Picked videos"),
  ],
  css: `.c-video-picks {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-video-picks__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--bc-space-2);
  margin-block-end: var(--bc-space-3);
}
.c-video-picks__more {
  margin-inline-start: auto;
}
.c-video-picks__items {
  display: grid;
  gap: var(--bc-space-4);
  padding: 0;
  list-style: none;
}
@media (min-width: 40em) {
  .c-video-picks__items {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (min-width: 64em) {
  .c-video-picks__items {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.c-video-picks__poster {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--bc-color-surface);
}
.c-video-picks__image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
@media (prefers-reduced-motion: no-preference) {
  .c-video-picks__image {
    transition: transform 0.3s ease;
  }
  .c-video-picks__poster:hover .c-video-picks__image,
  .c-video-picks__poster:focus-visible .c-video-picks__image {
    transform: scale(1.03);
  }
}
.c-video-picks__play {
  position: relative;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--bc-color-primary);
}
.c-video-picks__play::after {
  content: "";
  position: absolute;
  inset: 0;
  margin: auto;
  translate: 2px 0;
  width: 0;
  height: 0;
  border-block: 10px solid transparent;
  border-inline-start: 16px solid var(--bc-color-on-primary);
}
.c-video-picks__title {
  margin-block-start: var(--bc-space-2);
}
.c-video-picks__date {
  color: var(--bc-color-muted-text);
  font-size: 0.875em;
}
.c-video-picks__description {
  margin-block-start: var(--bc-space-1);
  white-space: pre-line;
}
.c-video-picks__dialog {
  width: min(100vw - 2 * var(--bc-space-3), 1100px);
  max-width: none;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--bc-color-text);
}
.c-video-picks__dialog::backdrop {
  background: color-mix(in srgb, var(--bc-color-background) 90%, transparent);
}
.c-video-picks__dialog-body {
  display: grid;
  gap: var(--bc-space-2);
  justify-items: end;
}
.c-video-picks__frame {
  justify-self: stretch;
  aspect-ratio: 16 / 9;
  background: var(--bc-color-text);
}
.c-video-picks__player {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.c-video-picks__dialog .c-video-picks__consent {
  justify-self: stretch;
}
.c-video-picks__close {
  min-height: 44px;
}
${playerConsentCss("c-video-picks")}`,
  render: VideoPicks,
});
