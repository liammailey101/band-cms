"use client";

import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import { focusStyle } from "./media";

export type LightboxPhoto = { src: string; srcSet: string; alt: string; width: number | null; height: number | null; caption: string; credit: string; focus: string | null };

type Props = {
  /** The gallery's title, shown above the photo. */
  title: string;
  photos: LightboxPhoto[];
  showCaptions: boolean;
  /** A strip of small photos to pick from. */
  showThumbnails: boolean;
  /** The gallery's photos as the server rendered them: links (`data-photo="<n>"`) to each large image. */
  children: ReactNode;
};

/**
 * The Photo gallery lightbox. Without JavaScript each thumbnail is a link to
 * its large image. With it, the link opens a modal `<dialog>` instead: the page
 * behind is inert, Escape closes it, focus returns to the thumbnail, and the
 * arrow keys, a sideways swipe, or Previous and Next step through the
 * photos. Only the photo on show loads (and, with the strip of small photos
 * on, their thumbnails).
 */
export function GalleryLightbox({ title, photos, showCaptions, showThumbnails, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const swipeFrom = useRef<number | null>(null);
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

  function onTouchStart(event: TouchEvent) {
    swipeFrom.current = event.touches.length === 1 ? event.touches[0].clientX : null;
  }

  function onTouchEnd(event: TouchEvent) {
    const from = swipeFrom.current;
    swipeFrom.current = null;
    if (from === null) return;
    const moved = event.changedTouches[0].clientX - from;
    if (Math.abs(moved) > 50) step(moved < 0 ? 1 : -1);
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
            <p className="c-photo-gallery__lightbox-title">{title}</p>
            <figure onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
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
            {showThumbnails ? (
              <div className="c-photo-gallery__lightbox-thumbnails">
                {photos.map((p, i) => (
                  <button key={i} type="button" className="c-photo-gallery__lightbox-thumbnail" aria-current={i === index} onClick={() => setIndex(i)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.src} srcSet={p.srcSet} style={focusStyle(p)} sizes="3.5rem" alt="" width={p.width ?? undefined} height={p.height ?? undefined} loading="lazy" decoding="async" />
                    <span className="bc-visually-hidden">{`Photo ${i + 1}`}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </dialog>
    </div>
  );
}
