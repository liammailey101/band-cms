# How band Sites are styled

Band Sites use plain, hand-written CSS (ADR 0007). Every Site gets one stylesheet, built by `src/themes/stylesheet.ts`, in four cascade layers declared up front in this fixed order:

```css
@layer reset, components, theme, custom;
```

A later layer always wins over an earlier one, whatever the selectors' specificity:

| Layer | Holds | From |
|---|---|---|
| `reset` | Box sizing, plain-element defaults, `.bc-button`, reduced motion | `src/themes/stylesheet.ts` |
| `components` | Each Component's base CSS | the `css` of each definition in the Component library |
| `theme` | The Site's design tokens as custom properties on `:root` | the Site's Theme (`src/themes/tokens.ts`) |
| `custom` | The Site's own customer CSS | #8 (empty until then) |

Visitors get the published Theme version; private preview links show the newest saved version, so a Designer can check a Theme change before publishing it. A preview shows everything unpublished together: the Theme screen's preview opens the home Page with its own Draft, if it has one, and a Page's preview shows unpublished Theme changes too. Publishing a Theme is refused if someone saved a newer version after the Designer loaded the screen.

## Design tokens (public contract)

Component CSS and customer CSS read the Theme only through these custom properties. Rename one only by keeping the old name working.

| Property | Token |
|---|---|
| `--bc-color-background`, `--bc-color-surface` | Page and panel backgrounds |
| `--bc-color-text`, `--bc-color-muted-text` | Text and quiet text |
| `--bc-color-primary`, `--bc-color-on-primary` | Main colour and text on it |
| `--bc-color-link` | Links and focus outlines |
| `--bc-font-heading`, `--bc-font-body` | Font stacks |
| `--bc-space-1` … `--bc-space-6` | Spacing: 1, 2, 3, 4, 6 and 8 times the spacing step |
| `--bc-radius` | Corner radius |
| `--bc-button-background`, `--bc-button-text`, `--bc-button-border` | Set by the button style (solid or outline) |

Saving a Theme is refused when a text colour falls below WCAG AA contrast (4.5:1) against its background (ADR 0006): text on both backgrounds, quiet text, links, text on the main colour, and the main colour itself for outline buttons.

## Component CSS rules

- Use only the Component's own `c-<type>` class names (for example `.c-rich-text`) and shared `bc-` classes. Customer CSS targets these names, so they don't change once released.
- Take every colour, font, spacing and radius from a `--bc-*` property; never a fixed value. A test checks that the library's Component CSS has no hex colours.

## Fonts

Themes choose from a fixed list of Google Fonts families (`src/themes/fonts.ts`), loaded from `FONT_CSS_ORIGIN` (default Bunny Fonts, which serves the same catalogue without logging visitors). Uploaded fonts come after the media library (#9).
