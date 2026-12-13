"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { clockTime, EMPTY_QUEUE, siteAudioQueue, type QueueTrack } from "./audio-queue";
import { useKeepPlayingAcrossPages } from "./keep-playing";

type Props = {
  /** What the player offers before a visitor chooses anything: a Release's tracks, or a hand-picked list. */
  tracks: QueueTrack[];
  /** The player's name for screen readers (its region's label). */
  label: string;
  showVolume: boolean;
};

const noSubscription = () => () => {};

/**
 * The Audio player (#185), in the Site frame: play/pause, previous and next,
 * a seek slider, volume, and the track and Release playing. It shows the
 * page's one audio queue (src/components/audio-queue.ts), so tracklist play
 * buttons play through it too, and keeps playing as the visitor moves
 * between the Site's Pages. Nothing plays until the visitor presses play
 * (WCAG 1.4.2). It needs JavaScript, so it shows only once that has run.
 */
export function AudioPlayer({ tracks, label, showVolume }: Props) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const queue = ready ? siteAudioQueue() : null;
  const state = useSyncExternalStore(queue?.subscribe ?? noSubscription, queue?.getState ?? (() => EMPTY_QUEUE), () => EMPTY_QUEUE);
  useEffect(() => queue?.offer(tracks), [queue, tracks]);
  useKeepPlayingAcrossPages(state.index >= 0);
  if (!queue) return null;

  const loaded = state.index >= 0;
  const shown = state.tracks[loaded ? state.index : 0] ?? tracks[0];
  // Nothing offered and nothing sent yet: nothing to show, though it still keeps whatever is pressed playing.
  if (!shown) return null;
  const name = `${shown.title}${shown.clip ? " (clip)" : ""}`;
  const atLast = !loaded || state.index >= state.tracks.length - 1;
  const max = Math.max(state.duration, 0);

  return (
    <section className="c-audio-player" aria-label={label || "Audio player"} data-playing={state.playing ? "" : undefined}>
      <div className="c-audio-player__now" aria-live="polite">
        <p className="c-audio-player__title">{name}</p>
        <p className="c-audio-player__release">{shown.release}</p>
      </div>
      <div className="c-audio-player__controls">
        <button type="button" className="c-audio-player__button c-audio-player__previous" onClick={() => queue.previous()} disabled={!loaded}>
          <Icon path="M3 2h2v12H3zM14 2v12L6 8z" />
          <span className="bc-visually-hidden">Previous track</span>
        </button>
        <button type="button" className="c-audio-player__button c-audio-player__play" onClick={() => queue.toggle()}>
          <Icon path={state.playing ? "M4 2h3v12H4zM9 2h3v12H9z" : "M4 2l10 6-10 6z"} />
          <span className="bc-visually-hidden">{`${state.playing ? "Pause" : "Play"} ${name}`}</span>
        </button>
        <button type="button" className="c-audio-player__button c-audio-player__next" onClick={() => queue.next()} disabled={atLast}>
          <Icon path="M11 2h2v12h-2zM2 2v12l8-6z" />
          <span className="bc-visually-hidden">Next track</span>
        </button>
      </div>
      <div className="c-audio-player__seek">
        <span className="c-audio-player__time" aria-hidden="true">
          {clockTime(state.time)}
        </span>
        <input
          type="range"
          className="c-audio-player__slider"
          aria-label={`Position in ${shown.title}`}
          aria-valuetext={`${clockTime(state.time)} of ${clockTime(max)}`}
          min={0}
          max={max || 1}
          step={1}
          value={Math.min(state.time, max || 1)}
          disabled={!loaded || max === 0}
          onChange={(event) => queue.seek(Number(event.target.value))}
        />
        <span className="c-audio-player__time" aria-hidden="true">
          {clockTime(max)}
        </span>
      </div>
      {showVolume ? (
        <label className="c-audio-player__volume">
          <span className="bc-visually-hidden">Volume</span>
          <Icon path="M2 6h3l4-3v10L5 10H2z" />
          <input
            type="range"
            className="c-audio-player__slider"
            min={0}
            max={100}
            step={5}
            value={Math.round(state.volume * 100)}
            aria-valuetext={`${Math.round(state.volume * 100)}%`}
            onChange={(event) => queue.setVolume(Number(event.target.value) / 100)}
          />
        </label>
      ) : null}
    </section>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d={path} fill="currentColor" />
    </svg>
  );
}
