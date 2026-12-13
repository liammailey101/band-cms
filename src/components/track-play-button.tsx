"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { clockTime, EMPTY_QUEUE, siteAudioQueue, type QueueTrack } from "./audio-queue";

type Props = {
  /** The Release's tracks that have audio, in running order: the queue the button plays from. */
  tracks: QueueTrack[];
  /** This track's place in `tracks`. */
  index: number;
};

const noSubscription = () => () => {};

/**
 * A tracklist track's play button (#184): plays the track, then the
 * Release's next tracks with audio, through the page's one audio queue (and
 * so the Audio player, where the Site has one). Named "Play" or "Pause" and
 * the track, so it reads right whichever track is loaded. Not shown without
 * JavaScript, which it needs.
 */
export function TrackPlayButton({ tracks, index }: Props) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const queue = ready ? siteAudioQueue() : null;
  const state = useSyncExternalStore(queue?.subscribe ?? noSubscription, queue?.getState ?? (() => EMPTY_QUEUE), () => EMPTY_QUEUE);
  if (!queue) return null;
  const track = tracks[index]!;
  const current = state.index >= 0 && state.tracks[state.index]?.src === track.src;
  const playing = current && state.playing;
  const action = playing ? "Pause" : "Play";
  return (
    <span className="c-release-tracklist__audio">
      <button type="button" className="c-release-tracklist__play" data-playing={playing ? "" : undefined} onClick={() => queue.playFrom(tracks, index)}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          {playing ? <path d="M4 2h3v12H4zM9 2h3v12H9z" fill="currentColor" /> : <path d="M4 2l10 6-10 6z" fill="currentColor" />}
        </svg>
        <span className="bc-visually-hidden">{`${action} ${track.title}${track.clip ? " (clip)" : ""}`}</span>
      </button>
      {track.clip ? (
        <span className="c-release-tracklist__clip" aria-hidden="true">
          Clip
        </span>
      ) : null}
      {current && state.duration > 0 ? (
        <span className="c-release-tracklist__progress">
          <span className="bc-visually-hidden">Played </span>
          {clockTime(state.time)}
          <span aria-hidden="true"> / </span>
          <span className="bc-visually-hidden"> of </span>
          {clockTime(state.duration)}
        </span>
      ) : null}
    </span>
  );
}
