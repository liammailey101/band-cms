"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A short muted video looping behind a hero, with a Pause button (WCAG 2.2.2
 * Pause, Stop, Hide). It exists only once the browser's script runs and the
 * visitor hasn't asked for less motion or to save data: everyone else, and
 * every visitor until then, sees the still picture under it. The video is
 * decoration with no sound, so it is hidden from screen readers.
 *
 * `block` names the Component it belongs to: its parts are `${block}__video`
 * and `${block}__pause`.
 */
export function HeroVideo({ src, block }: { src: string; block: string }) {
  const [allowed, setAllowed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    const follow = () => setAllowed(!reduce.matches && !saveData);
    follow();
    reduce.addEventListener("change", follow);
    return () => reduce.removeEventListener("change", follow);
  }, []);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    // Muted before playing, or browsers refuse to start it without a click.
    element.muted = true;
    if (paused) element.pause();
    // A browser that still refuses (such as in low power mode) leaves the still picture showing.
    else element.play().catch(() => setPlaying(false));
  }, [allowed, paused]);

  if (!allowed) return null;
  return (
    <>
      <video
        ref={video}
        className={`${block}__video`}
        src={src}
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        // Shown from its first frame on, so a slow start never blanks the still picture.
        data-playing={playing ? "" : undefined}
        onPlaying={() => setPlaying(true)}
      />
      <button type="button" className={`${block}__pause`} aria-pressed={paused} onClick={() => setPaused(!paused)}>
        Pause video
      </button>
    </>
  );
}
