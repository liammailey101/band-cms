"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A short muted video looping over a hero's still picture, with a button to
 * pause and play it again (WCAG 2.2.2 Pause, Stop, Hide). It exists only once
 * the browser's script runs and the visitor hasn't asked for less motion or
 * to save data: everyone else, and every visitor until then, sees the still.
 * The video and its button show from its first frame, so a slow or refused
 * start never blanks the still or offers to pause nothing. The video is
 * decoration with no sound, so it is hidden from screen readers.
 *
 * `block` is the Component's class name: its parts are `${block}__video` and `${block}__pause`.
 */
export function HeroVideo({ src, block }: { src: string; block: string }) {
  const [allowed, setAllowed] = useState(false);
  const [started, setStarted] = useState(false);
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
    // Refused (such as in low power mode) or interrupted by a pause: the still picture stays.
    else element.play().catch(() => {});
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
        data-playing={started ? "" : undefined}
        onPlaying={() => setStarted(true)}
      />
      {started ? (
        <button type="button" className={`${block}__pause`} onClick={() => setPaused(!paused)}>
          {paused ? "Play video" : "Pause video"}
        </button>
      ) : null}
    </>
  );
}
