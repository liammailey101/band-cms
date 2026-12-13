import { CONSENT_PATH } from "../sites/consent";
import { LEGAL_PATHS, LEGAL_TITLES } from "../sites/legal-documents";

/**
 * The cookie banner, shown on every Page of a Site until the visitor
 * chooses (src/sites/consent.ts). It sits at the top of the page in the
 * normal flow, never over it, so it can't hide what has focus (WCAG
 * 2.4.11), and both choices are equally easy, as the ICO expects. It works
 * without JavaScript: the buttons post the choice and come back.
 */
export function ConsentBanner({ returnPath }: { returnPath: string }) {
  return (
    <section className="bc-consent" aria-labelledby="bc-consent-title">
      <h2 id="bc-consent-title" className="bc-consent__title">
        Cookies on this site
      </h2>
      <p>
        This site uses the cookies it needs to work. If you allow it, it also loads things from other services, such as video and music
        players, which set their own cookies. <a href={LEGAL_PATHS.cookies}>Read about cookies</a>
      </p>
      <form method="post" action={CONSENT_PATH} className="bc-consent__choices">
        <input type="hidden" name="returnPath" value={returnPath} />
        <button type="submit" name="choice" value="all" className="bc-button">
          Accept all cookies
        </button>
        <button type="submit" name="choice" value="essential" className="bc-button">
          Essential cookies only
        </button>
      </form>
    </section>
  );
}

/** After every Page: the way back to the cookie choice, so withdrawing consent is as easy as giving it. */
export function CookieSettingsLink({ withLegalLinks = false }: { withLegalLinks?: boolean }) {
  if (withLegalLinks) {
    // A Page without the Site frame has no footer, so the Legal pages are linked here instead.
    return (
      <nav className="bc-cookie-settings bc-legal-links" aria-label="Legal">
        <ul className="bc-legal-links__items">
          <li>
            <a href={LEGAL_PATHS.privacy}>{LEGAL_TITLES.privacy}</a>
          </li>
          <li>
            <a href={LEGAL_PATHS.accessibility}>{LEGAL_TITLES.accessibility}</a>
          </li>
          <li>
            <a href={LEGAL_PATHS.cookies}>Cookie settings</a>
          </li>
        </ul>
      </nav>
    );
  }
  return (
    <p className="bc-cookie-settings">
      <a href={LEGAL_PATHS.cookies}>Cookie settings</a>
    </p>
  );
}

/** The banner's base CSS, in the reset layer with the other shared `bc-` classes. */
export const CONSENT_CSS = `.bc-consent {
  display: grid;
  gap: var(--bc-space-2);
  padding: var(--bc-space-3);
  background: var(--bc-color-surface);
  color: var(--bc-color-text);
  border-block-end: 1px solid var(--bc-color-muted-text);
}
.bc-consent__title { font-size: 1.25rem; }
.bc-consent p { max-width: 70ch; }
.bc-consent__choices {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-2);
}
.bc-consent__choices .bc-button { min-height: 44px; }
.bc-cookie-settings {
  padding: var(--bc-space-2) var(--bc-space-3);
  font-size: 0.875rem;
  text-align: center;
}
.bc-legal-links__items {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--bc-space-1) var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.bc-preview-note {
  padding: var(--bc-space-2) var(--bc-space-3);
  background: var(--bc-color-surface);
  color: var(--bc-color-text);
  border-block-end: 1px solid var(--bc-color-muted-text);
  font-size: 0.875rem;
}
.bc-legal-links__items a {
  display: inline-block;
  padding-block: var(--bc-space-1);
}`;
