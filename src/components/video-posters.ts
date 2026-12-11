/**
 * The look shared by Components that show videos as posters playing in a
 * pop-up player (src/components/video-picks-player.tsx): Picked videos and
 * the Video gallery's "posters" layout (whose inline players use the
 * same frame and player classes). Class names are each Component's own
 * (`<block>__poster`, `<block>__dialog`, ...), so its CSS contract stays its own.
 */

export function videoPosterClassNames(block: string, name: string) {
  return [
    { selector: `.${block}__poster`, description: `${name}: the 16:9 poster that plays the video` },
    { selector: `.${block}__image`, description: `${name}: the poster's still (YouTube videos)` },
    { selector: `.${block}__play`, description: `${name}: the round play mark on the poster` },
    { selector: `.${block}__dialog`, description: `${name}: the pop-up player` },
    { selector: `.${block}__dialog-body`, description: `${name}: the pop-up's player and Close button` },
    { selector: `.${block}__frame`, description: `${name}: the 16:9 box holding a player` },
    { selector: `.${block}__player`, description: `${name}: a player (YouTube, Vimeo or the browser's own)` },
    { selector: `.${block}__close`, description: `${name}: the pop-up's Close button` },
  ];
}

export function videoPosterCss(block: string) {
  return `.${block}__poster {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--bc-color-surface);
}
.${block}__image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
@media (prefers-reduced-motion: no-preference) {
  .${block}__image {
    transition: transform 0.3s ease;
  }
  .${block}__poster:hover .${block}__image,
  .${block}__poster:focus-visible .${block}__image {
    transform: scale(1.03);
  }
}
.${block}__play {
  position: relative;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--bc-color-primary);
}
.${block}__play::after {
  content: "";
  position: absolute;
  inset: 0;
  margin: auto;
  translate: 2px 0;
  width: 0;
  height: 0;
  border-block: 10px solid transparent;
  border-inline-start: 16px solid var(--bc-color-on-primary);
}
.${block}__dialog {
  width: min(100vw - 2 * var(--bc-space-3), 1100px);
  max-width: none;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--bc-color-text);
}
.${block}__dialog::backdrop {
  background: color-mix(in srgb, var(--bc-color-background) 90%, transparent);
}
.${block}__dialog-body {
  display: grid;
  gap: var(--bc-space-2);
  justify-items: end;
}
.${block}__frame {
  justify-self: stretch;
  aspect-ratio: 16 / 9;
  background: var(--bc-color-text);
}
.${block}__player {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.${block}__dialog .${block}__consent {
  justify-self: stretch;
}
.${block}__close {
  min-height: 44px;
}`;
}
