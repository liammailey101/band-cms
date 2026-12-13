"use client";

import { useEffect, useId, useState } from "react";
import { spokenTimeLeft, timeLeft, unitName, type CountdownUnit } from "./countdown-time";

export type CountdownClockProps = {
  /** The target and the server's now, in milliseconds: the first render uses the server's, so the Page shows the same before and after its script runs. */
  target: number;
  serverNow: number;
  units: CountdownUnit[];
  label: string;
  after: "message" | "hide";
  afterMessage: string;
};

/**
 * The Countdown as visitors see it: rendered by the server with the time left, then ticking in the
 * browser. Screen readers get the time to the minute in text that is never a live region, so it is
 * read when they reach it and never announced every second. With reduced motion asked for, seconds
 * are left out and it ticks once a minute; a Pause button stops it (WCAG 2.2.2).
 */
export function CountdownClock({ target, serverNow, units, label, after, afterMessage }: CountdownClockProps) {
  const [now, setNow] = useState(serverNow);
  const [calm, setCalm] = useState(false);
  const [paused, setPaused] = useState(false);
  const [enhanced, setEnhanced] = useState(false);
  const labelId = useId();
  const shown = calm && units.length > 1 ? units.filter((unit) => unit !== "seconds") : units;
  const ticks = shown.includes("seconds") ? 1000 : 60_000;

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const follow = () => setCalm(reduce.matches);
    follow();
    setEnhanced(true);
    reduce.addEventListener("change", follow);
    return () => reduce.removeEventListener("change", follow);
  }, []);

  useEffect(() => {
    if (!enhanced || paused) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      const moment = Date.now();
      setNow(moment);
      if (moment >= target) window.clearInterval(timer);
    }, ticks);
    return () => window.clearInterval(timer);
  }, [enhanced, paused, ticks, target]);

  const left = timeLeft(target, now, shown);
  if (!left) {
    if (after === "hide" || !afterMessage) return null;
    return (
      <section className="c-countdown c-countdown--over" aria-label="Countdown">
        <p className="c-countdown__message">{afterMessage}</p>
      </section>
    );
  }
  return (
    <section className="c-countdown" {...(label ? { "aria-labelledby": labelId } : { "aria-label": "Countdown" })}>
      {label ? (
        <p className="c-countdown__label" id={labelId}>
          {label}
        </p>
      ) : null}
      <p className="c-countdown__clock">
        <span className="c-countdown__units" aria-hidden="true">
          {left.map(({ unit, value }, i) => (
            <span key={unit} className={`c-countdown__unit c-countdown__unit--${unit}`}>
              <span className="c-countdown__number">{i === 0 ? String(value) : String(value).padStart(2, "0")}</span>
              <span className="c-countdown__name">{unitName(unit, value)}</span>
            </span>
          ))}
        </span>
        <span className="bc-visually-hidden">{`${spokenTimeLeft(target, now, shown)} left`}</span>
      </p>
      {enhanced ? (
        <button type="button" className="c-countdown__pause" aria-pressed={paused} onClick={() => setPaused(!paused)}>
          Pause countdown
        </button>
      ) : null}
    </section>
  );
}
