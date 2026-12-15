import { z } from "zod";
import { siteHasPlus } from "../billing/plus-check";
import { isoSiteDate } from "../content/dates";
import { latestRelease, liveReleaseById, liveReleasesBySlug, type SiteRelease } from "../content/releases-public";
import { playableTracks } from "../content/track-audio-public";
import type { QueueTrack } from "./audio-queue";
import { AudioPlayer } from "./audio-player";
import { defineComponent, type ComponentContext } from "./definition";

/** "release-url-name | Track title", one per line: the hand-picked tracks. */
export function parsePickedTracks(text: string) {
  const picked: { release: string; title: string }[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const bar = line.indexOf("|");
    if (bar < 0) return null;
    const [release, title] = [line.slice(0, bar).trim().toLowerCase(), line.slice(bar + 1).trim()];
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(release) || !title || title.length > 200) return null;
    picked.push({ release, title });
  }
  return picked.length <= 100 ? picked : null;
}

const schema = z.object({
  label: z.string().trim().max(200),
  source: z.enum(["latest", "release", "picked"]),
  release: z.union([z.uuid(), z.literal("")]),
  picked: z
    .string()
    .max(20_000)
    .refine((text) => parsePickedTracks(text) !== null, "Put each track on its own line as the Release's URL name | the track's title, such as teenage-kicks-ep | Teenage Kicks."),
  showVolume: z.boolean(),
});
type Props = z.infer<typeof schema>;

/**
 * The tracks with audio the player offers (perhaps none: it then shows only
 * what tracklist play buttons send it), or null on a Standard Site, where it
 * is not shown at all.
 */
type Data = QueueTrack[] | null;

async function playable(context: ComponentContext, items: { release: SiteRelease; title?: string }[]) {
  const tracks = items.flatMap(({ release, title }) => release.tracks.filter((track) => title === undefined || track.title.toLowerCase() === title.toLowerCase()).map((track) => ({ release: release.title, track })));
  return (await playableTracks(context.db, context.artistId, tracks)).filter((track): track is QueueTrack => track !== null);
}

/**
 * The Audio player (CONTEXT.md: Audio player), a Plus feature: placed once in
 * the Site frame, it plays the Artist's uploaded audio and keeps playing as
 * visitors move between Pages (src/components/audio-player.tsx).
 */
export const audioPlayerComponent = defineComponent<Props, Data>({
  type: "audio-player",
  name: "Audio player",
  description: "Plays the Artist's uploaded audio and keeps playing as visitors move between Pages. Release play buttons send their tracks to it. Plus Sites only.",
  frame: "once",
  schema,
  defaults: { label: "Audio player", source: "latest", release: "", picked: "", showVolume: true },
  fields: [
    { name: "label", label: "Name read to screen reader users", kind: "text", hint: "Such as Listen to the new album. Not shown." },
    {
      name: "source",
      label: "What it offers",
      kind: "select",
      options: [
        { value: "latest", label: "The latest Release out" },
        { value: "release", label: "One Release, chosen below" },
        { value: "picked", label: "Tracks picked below" },
      ],
    },
    { name: "release", label: "Release", kind: "content", contentType: "release", emptyLabel: "None chosen" },
    {
      name: "picked",
      label: "Picked tracks",
      kind: "textarea",
      hint: "One per line, in the order to play: the Release's URL name | the track's title, such as teenage-kicks-ep | Teenage Kicks. Only tracks with audio play.",
    },
    { name: "showVolume", label: "Show a volume slider", kind: "checkbox", hint: "Phones and tablets set the volume with their own buttons." },
  ],
  async load({ source, release, picked }, context) {
    if (!(await siteHasPlus(context.db, context.siteId))) return null;
    let tracks: QueueTrack[] = [];
    if (source === "picked") {
      const lines = parsePickedTracks(picked) ?? [];
      const releases = await liveReleasesBySlug(context.db, context.artistId, lines.map((line) => line.release));
      tracks = await playable(context, lines.flatMap((line) => { const found = releases.get(line.release); return found ? [{ release: found, title: line.title }] : []; }));
    } else {
      const chosen = source === "release" ? (release ? await liveReleaseById(context.db, context.artistId, release) : null) : await latestRelease(context.db, context.artistId, isoSiteDate(context.now));
      tracks = chosen ? await playable(context, [{ release: chosen }]) : [];
    }
    return tracks;
  },
  classNames: [
    { selector: ".c-audio-player", description: "Audio player: the whole player ([data-playing] while it plays)" },
    { selector: ".c-audio-player__now", description: "Audio player: the track and Release shown" },
    { selector: ".c-audio-player__title", description: "Audio player: the track's title" },
    { selector: ".c-audio-player__release", description: "Audio player: the Release it is from" },
    { selector: ".c-audio-player__controls", description: "Audio player: the previous, play/pause and next buttons" },
    { selector: ".c-audio-player__button", description: "Audio player: each of those buttons" },
    { selector: ".c-audio-player__play", description: "Audio player: the play/pause button" },
    { selector: ".c-audio-player__previous, .c-audio-player__next", description: "Audio player: the previous and next track buttons" },
    { selector: ".c-audio-player__seek", description: "Audio player: the position slider with the times either side" },
    { selector: ".c-audio-player__time", description: "Audio player: the time played and the track's length" },
    { selector: ".c-audio-player__slider", description: "Audio player: the position and volume sliders" },
    { selector: ".c-audio-player__volume", description: "Audio player: the volume slider and its icon" },
  ],
  css: `.c-audio-player {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bc-space-1) var(--bc-space-3);
  padding: var(--bc-space-2) var(--bc-space-3);
  background: var(--bc-color-surface);
  color: var(--bc-color-text);
  border-top: 1px solid var(--bc-color-muted-text);
}
.c-audio-player__now {
  flex: 1 1 12rem;
  min-width: 0;
}
.c-audio-player__now p {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.c-audio-player__title {
  font-weight: 700;
}
.c-audio-player__release {
  font-size: 0.875em;
  color: var(--bc-color-muted-text);
}
.c-audio-player__controls {
  display: flex;
  gap: var(--bc-space-1);
}
.c-audio-player__button {
  display: inline-grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  padding: 0;
  border: 1px solid var(--bc-button-border);
  border-radius: 50%;
  background: transparent;
  color: var(--bc-color-text);
  cursor: pointer;
}
.c-audio-player__play {
  background: var(--bc-button-background);
  color: var(--bc-button-text);
}
.c-audio-player__button:disabled {
  opacity: 0.5;
  cursor: default;
}
.c-audio-player__seek,
.c-audio-player__volume {
  display: flex;
  align-items: center;
  gap: var(--bc-space-1);
}
.c-audio-player__seek {
  flex: 2 1 14rem;
}
.c-audio-player__seek .c-audio-player__slider {
  flex: 1;
}
.c-audio-player__volume .c-audio-player__slider {
  width: 6rem;
}
.c-audio-player__slider {
  min-height: 1.5rem;
  accent-color: var(--bc-color-primary);
}
.c-audio-player__time {
  font-size: 0.875em;
  font-variant-numeric: tabular-nums;
  color: var(--bc-color-muted-text);
}`,
  render: ({ label, showVolume, data }) => (data ? <AudioPlayer tracks={data} label={label} showVolume={showVolume} /> : null),
});
