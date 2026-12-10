import { CONSENT_PATH } from "../sites/consent";
import { LEGAL_PATHS } from "../sites/legal-documents";
import type { ComponentContext } from "./definition";

/** What a Component with third-party players needs to know: whether they may load, and where a choice should return to. */
export type PlayerConsentData = { allowed: boolean; returnPath: string };

/** Players load only once the visitor accepts all cookies (previews always show them). */
export function playerConsent(context: ComponentContext): PlayerConsentData {
  const query = context.query.toString();
  const page = context.pageNumber > 1 ? `${context.basePath === "/" ? "" : context.basePath}/page/${context.pageNumber}` : context.basePath;
  return { allowed: context.consent === "all", returnPath: page + (query ? `?${query}` : "") };
}

/**
 * In place of a player that sets cookies, until the visitor accepts them:
 * what it is, a button that accepts and comes back to the player, and a
 * link to the cookie page. Class names are the Component's own
 * (`<block>__consent…`), so its CSS contract stays its own.
 */
export function PlayerConsent({ block, service, title, returnPath }: { block: string; service: string; title: string; returnPath: string }) {
  return (
    <div className={`${block}__consent`}>
      <p>
        {`This ${service} player sets cookies, so it loads only if you allow them. `}
        <a href={LEGAL_PATHS.cookies}>About cookies</a>
      </p>
      <form method="post" action={CONSENT_PATH}>
        <input type="hidden" name="choice" value="all" />
        <input type="hidden" name="returnPath" value={returnPath} />
        <button type="submit" className={`bc-button ${block}__consent-button`}>
          Allow cookies and show the player
          <span className="bc-visually-hidden">{`: ${title}`}</span>
        </button>
      </form>
    </div>
  );
}

/** Base CSS for a Component's consent box, under its own class names. */
export function playerConsentCss(block: string) {
  return `.${block}__consent {
  display: grid;
  gap: var(--bc-space-2);
  justify-items: start;
  padding: var(--bc-space-3);
  border: 1px solid var(--bc-color-muted-text);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
  color: var(--bc-color-text);
}
.${block}__consent-button {
  min-height: 44px;
}`;
}

/** The consent box's class names, for a Component's `classNames`. */
export function playerConsentClassNames(block: string, name: string) {
  return [
    { selector: `.${block}__consent`, description: `${name}: in place of the player until the visitor allows cookies` },
    { selector: `.${block}__consent-button`, description: `${name}: the button that allows cookies and shows the player` },
  ];
}
