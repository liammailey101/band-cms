"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import type { StreamingPlayer } from "./embeds";
import { clickPing } from "../analytics/actions";

export type ReleasePlayer = StreamingPlayer & { service: string; name: string; link: string; icon: string };

type Props = {
  label: string;
  title: string;
  players: ReleasePlayer[];
  /** Shown in place of a player until the visitor allows cookies; null once they have. */
  consentBox: ReactNode | null;
};

/**
 * "Listen on" and a button for each streaming service with a player: pressing
 * one opens its player below (pressing it again closes it). Nothing from the
 * service loads until then, and until the visitor allows cookies the cookie
 * choice shows in its place. Without JavaScript each is a link to the
 * Release on that service.
 */
export function ReleasePlayers({ label, title, players, consentBox }: Props) {
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const panel = useId();
  useEffect(() => setReady(true), []);
  const shown = open === null ? null : players[open];
  return (
    <div className="c-release-links__players">
      <p className="c-release-links__players-label">{label}</p>
      <ul className="c-release-links__player-buttons">
        {players.map((player, i) => {
          const contents = (
            <>
              <svg className="c-release-links__player-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={player.icon} />
              </svg>
              {player.name}
            </>
          );
          return (
            <li key={player.service}>
              {ready ? (
                <button type="button" className="c-release-links__player-button" aria-pressed={open === i} aria-controls={panel} onClick={() => setOpen(open === i ? null : i)}>
                  {contents}
                  <span className="bc-visually-hidden">{`: play ${title}`}</span>
                </button>
              ) : (
                <a className="c-release-links__player-button" href={player.link} ping={clickPing("listen-click")}>
                  {contents}
                  <span className="bc-visually-hidden">{`: ${title}`}</span>
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <div id={panel} className="c-release-links__player">
        {shown ? (
          consentBox ?? (
            <iframe
              key={shown.service}
              src={shown.src}
              title={`${title} on ${shown.name}`}
              height={shown.height}
              loading="lazy"
              allow="autoplay; encrypted-media; fullscreen; clipboard-write"
            />
          )
        ) : null}
      </div>
    </div>
  );
}
