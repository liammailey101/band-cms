"use client";

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";

export type DialogSong = { title: string; writers: string; lyrics: string; href: string };

type Props = {
  songs: DialogSong[];
  /** The list as the server rendered it: each Song with lyrics a link (`data-song="<n>"`) to its page. */
  children: ReactNode;
};

/**
 * The song list's lyrics: without JavaScript each Song with lyrics is a link
 * to its page. With it, the link opens a modal `<dialog>` with the title, who
 * wrote it and the lyrics, and a link to the Song's page: the page behind is
 * inert, Escape, Close or a click outside closes it, and focus returns to
 * the link.
 */
export function SongLyricsDialog({ songs, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pressedOnBackdrop = useRef(false);
  const [index, setIndex] = useState<number | null>(null);
  const titleId = useId();

  // Opens once the Song is in the dialog, so it is named and its Close button takes focus.
  useEffect(() => {
    if (index !== null && !dialog.current?.open) dialog.current?.showModal();
  }, [index]);

  function open(event: MouseEvent) {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[data-song]");
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    opener.current = link;
    setIndex(Number(link.dataset.song));
  }

  function closed() {
    setIndex(null);
    // Back to the Song's link (some browsers don't focus a link when it is clicked).
    opener.current?.focus();
  }

  // Closes on a click outside the box, but not when a drag that began inside (selecting lyrics) ends outside.
  function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (pressedOnBackdrop.current && event.target === dialog.current) dialog.current?.close();
  }

  const song = index === null ? null : songs[index];
  return (
    <div onClick={open}>
      {children}
      <dialog
        ref={dialog}
        className="c-song-list__dialog"
        aria-labelledby={titleId}
        onMouseDown={(event) => (pressedOnBackdrop.current = event.target === dialog.current)}
        onClick={closeOnBackdrop}
        onClose={closed}
      >
        {song ? (
          <div className="c-song-list__dialog-panel">
            <div className="c-song-list__dialog-head">
              <div>
                <h2 id={titleId} className="c-song-list__dialog-title">
                  {song.title}
                </h2>
                {song.writers ? <p className="c-song-list__dialog-writers">{`Written by ${song.writers}`}</p> : null}
              </div>
              <button type="button" className="c-song-list__close" onClick={() => dialog.current?.close()} autoFocus>
                <span aria-hidden="true">×</span>
                <span className="bc-visually-hidden">Close lyrics</span>
              </button>
            </div>
            <div className="c-song-list__dialog-lyrics" tabIndex={0} role="region" aria-label="Lyrics">
              {song.lyrics}
            </div>
            <p className="c-song-list__dialog-foot">
              <a href={song.href}>
                View full song page<span aria-hidden="true"> →</span>
              </a>
            </p>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
