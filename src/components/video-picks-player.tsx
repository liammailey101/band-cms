"use client";

import { useRef, useState, type MouseEvent, type ReactNode } from "react";

export type PlayableVideo = { title: string; service: string; /** The player's address, set to start playing. */ embed: string };

type Props = {
  /** The Component's class name: the pop-up's parts are named `<block>__dialog`, `<block>__frame`, and so on. */
  block: string;
  videos: PlayableVideo[];
  /** One per video, shown in place of its player until the visitor allows cookies; null once they have. */
  consentBoxes: ReactNode[] | null;
  /** The videos as the server rendered them: poster links (`data-video="<n>"`) to each video's own page. */
  children: ReactNode;
};

/**
 * The pop-up player of the Picked videos Component and the Video gallery's
 * "posters" layout. Without JavaScript each
 * poster is a link to the video on YouTube or Vimeo. With it, the poster
 * opens a modal `<dialog>` that plays the video: the page behind is inert,
 * Escape, Close or a click outside the player closes it (stopping the
 * video), and focus returns to the poster. Until the visitor allows cookies
 * the dialog holds the cookie choice instead of the player.
 */
export function VideoPicksPlayer({ block, videos, consentBoxes, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState<number | null>(null);

  function open(event: MouseEvent) {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[data-video]");
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    setIndex(Number(link.dataset.video));
    dialog.current?.showModal();
  }

  function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialog.current) dialog.current?.close();
  }

  const video = index === null ? null : videos[index];
  return (
    <div onClick={open}>
      {children}
      <dialog ref={dialog} className={`${block}__dialog`} aria-label={video?.title ?? "Video"} onClick={closeOnBackdrop} onClose={() => setIndex(null)}>
        {video ? (
          <div className={`${block}__dialog-body`}>
            {consentBoxes?.[index!] ?? (
              <div className={`${block}__frame`}>
                <iframe
                  className={`${block}__player`}
                  src={video.embed}
                  title={`${video.title} (${video.service} video)`}
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
            )}
            <button type="button" className={`bc-button ${block}__close`} onClick={() => dialog.current?.close()} autoFocus>
              Close<span className="bc-visually-hidden"> video</span>
            </button>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
