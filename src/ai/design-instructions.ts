import type { DirectionLook } from "../db/schema";
import type { DesignContext, DirectionsRequest, MixRequest } from "./design-model";

/**
 * What the creator tells the model about the job, the same for every brief.
 * Kept short: the model is capable, and the rules here are the ones the
 * Site's own checks and accessibility promise depend on.
 */
export const DESIGN_INSTRUCTIONS = `You design band and artist websites in Band CMS, a website builder for music management companies.

A Site is made from Components (header, hero, news list, gig list, gallery and so on) arranged on Pages. Every Site starts from a Base template, which sets the Pages, the Components on them, and a starting look. You choose the Base template that best fits the Designer's brief and write the Site's whole look as CSS: colours, fonts, spacing, layout details, everything the brief calls for.

How your CSS is used:
- It is the Site's custom CSS, in the last cascade layer, after the template's own custom CSS, so it wins over Component and template styles without needing !important.
- Target the published class names in the reference (and elements inside them), :root custom properties, and the page hooks listed. Other class names may change and must not be relied on.
- font-family may name the library fonts listed; Band CMS loads any it finds. Always end with a generic family. No @import or @font-face. url() only with https addresses.
- Previews fill lists with sample text and plain grey sample pictures; design for real band photos and words.

Every Site must meet WCAG 2.2 AA, so your CSS must too: text contrast at least 4.5:1 (3:1 for large text and for borders that show a control), a clearly visible focus style on links and buttons, nothing shown only by colour, any animation or transition stopped under prefers-reduced-motion, and layouts that work from a 320px-wide phone to a wide desktop screen without sideways scrolling.

Each look you give is a template id, the CSS, and a summary: two or three plain sentences in British English telling the Designer what the look is and why it fits their brief.`;

/** The reference the model designs against: the templates, the class names and the fonts. The same for every brief, so it can be cached. */
export function designReference(request: Pick<DesignContext, "templates" | "classNames" | "fonts">) {
  return [
    "Base templates (id: name. what it looks like):",
    ...request.templates.map((t) => `- ${t.id}: ${t.name}. ${t.description}`),
    "",
    "Library fonts:",
    request.fonts.join(", "),
    "",
    "Published class names and page hooks (selector: what it styles):",
    request.classNames,
  ].join("\n");
}

function briefOf(request: Pick<DesignContext, "artistName" | "siteName" | "brief">) {
  return `Artist: ${request.artistName}\nSite: ${request.siteName}\n\nDesign brief from the Designer:\n${request.brief}`;
}

const lookText = (look: DirectionLook) => `Template: ${look.templateId}\nSummary: ${look.summary}\nCSS:\n${look.css}`;

/** Ask for three directions; on a second try, what was wrong with the first answer. */
export function directionsMessage(request: DirectionsRequest) {
  const ask = `${briefOf(request)}\n\nOffer three Design directions for this brief: three looks clearly different from each other (in mood, colour and type, and where it helps, in Base template), each one a complete answer to the brief.`;
  if (!request.retry) return ask;
  const last = request.retry.answer.map((look, i) => `Direction ${i + 1}:\n${lookText(look)}`).join("\n\n");
  return `${ask}\n\nYour last answer could not be used: ${request.retry.problem}\nYour last answer was:\n${last}\n\nAnswer again with that fixed.`;
}

/** Ask for one direction mixing those offered, as the Designer asked. */
export function mixMessage(request: MixRequest) {
  const offered = request.offered.map((look) => `Direction ${look.number}:\n${lookText(look)}`).join("\n\n");
  const ask = `${briefOf(request)}\n\nDesign directions offered so far:\n\n${offered}\n\nThe Designer asks for a new direction mixing these: ${request.instruction}\nGive one complete look that does what they ask.`;
  if (!request.retry) return ask;
  return `${ask}\n\nYour last answer could not be used: ${request.retry.problem}\nYour last CSS was:\n${request.retry.answer.css}\n\nAnswer again with that fixed.`;
}
