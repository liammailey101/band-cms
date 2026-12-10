"use client";

import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

export type LightboxPhoto = { src: string; srcSet: string; alt: string; width: number | null; height: number | null; caption: string; credit: string };

type Props = {
  photos: LightboxPhoto[];
  showCaptions: boolean;
  /** The gallery's photos as the server rendered them: links (`data-photo="<n>"`) to each large image. */
  children: ReactNode;
};

/**
 * The Photo gallery lightbox. Without JavaScript each thumbnail is a link to
 * its large image. With it, the link opens a modal `<dialog>` instead: the page
 * behind is inert, Escape closes it, focus returns to the thumbnail, and the
 * arrow keys or Previous and Next step through the photos. Only the photo on
 * show loads.
 */
export function GalleryLightbox({ photos, showCaptions, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const total = photos.length;

  function open(event: MouseEvent) {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[data-photo]");
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    setIndex(Number(link.dataset.photo));
    dialog.current?.showModal();
  }

  function step(by: number) {
    setIndex((i) => (i === null ? i : Math.min(total - 1, Math.max(0, i + by))));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowLeft") step(-1);
    if (event.key === "ArrowRight") step(1);
  }

  const photo = index === null ? null : photos[index];
  return (
    <div onClick={open}>
      {children}
      <dialog
        ref={dialog}
        className="c-photo-gallery__lightbox"
        aria-label={index === null ? "Photo" : `Photo ${index + 1} of ${total}`}
        onKeyDown={onKeyDown}
        onClose={() => setIndex(null)}
      >
        {photo ? (
          <>
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.src} srcSet={photo.srcSet} sizes="100vw" alt={photo.alt} width={photo.width ?? undefined} height={photo.height ?? undefined} />
              {showCaptions && (photo.caption || photo.credit) ? (
                <figcaption>
                  {photo.caption}
                  {photo.credit ? <span className="c-photo-gallery__credit">{`Photo: ${photo.credit}`}</span> : null}
                </figcaption>
              ) : null}
            </figure>
            <div className="c-photo-gallery__lightbox-nav">
              <button type="button" onClick={() => step(-1)} disabled={index === 0}>
                Previous<span className="bc-visually-hidden"> photo</span>
              </button>
              <span>{`${index! + 1} / ${total}`}</span>
              <button type="button" onClick={() => step(1)} disabled={index === total - 1}>
                Next<span className="bc-visually-hidden"> photo</span>
              </button>
              <button type="button" className="c-photo-gallery__close" onClick={() => dialog.current?.close()} autoFocus>
                Close
              </button>
            </div>
          </>
        ) : null}
      </dialog>
    </div>
  );
}
