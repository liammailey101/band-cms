# How band Sites are styled

Band Sites use plain, hand-written CSS (ADR 0007). Every Site gets one stylesheet, built by `src/themes/stylesheet.ts`, in four cascade layers declared up front in this fixed order:

```css
@layer reset, components, theme, custom;
```

Visitors get it as a file of its own, `/_site.css?h=<hash>` on the Site's host (`src/sites/site-stylesheet.ts`), so browsers download it once and keep it: the hash is of the CSS itself, so a new Theme version or a new release of the app gives it a new address. Previews of unpublished Theme changes put the stylesheet in the page instead.

A later layer always wins over an earlier one, whatever the selectors' specificity:

| Layer | Holds | From |
|---|---|---|
| `reset` | Box sizing, plain-element defaults, shared `bc-` classes (`.bc-button`, `.bc-pager`, `.bc-list-summary`, `.bc-skip-link`, `.bc-consent`, `.bc-cookie-settings`, `.bc-legal-links`, `.bc-preview-note`), reduced motion | `src/themes/stylesheet.ts`, `src/components/paging.tsx`, `src/components/consent-banner.tsx` |
| `components` | The layout primitives (`.bc-stack` and the rest, see below), then each Component's base CSS | `src/themes/layout-primitives.ts`, then the `css` of each definition in the Component library |
| `theme` | The Site's design tokens as custom properties on `:root`; those made from other tokens (button colours) again on `.bc-page` (see "Styling one Page or part of a Site") | the Site's Theme (`src/themes/tokens.ts`) |
| `custom` | The Site's own custom CSS | the Site's Theme (see below) |

Visitors get the published Theme version; private preview links show the newest saved version, so a Designer can check a change of look before publishing it. A preview shows everything unpublished together: the Look screen's preview shows the home Page with its own Draft, if it has one, and a Page's preview shows unpublished changes of look too. Publishing a Theme is refused if someone saved a newer version after the Designer loaded the screen.

## Design tokens (public contract)

Component CSS and custom CSS read the Theme only through these custom properties. Rename one only by keeping the old name working.

| Property | Token |
|---|---|
| `--bc-color-background`, `--bc-color-surface` | Page and panel backgrounds |
| `--bc-color-content-background` | Behind each Page's own content (the Page content Component, between header and footer); the page background in Themes saved before it existed |
| `--bc-color-text`, `--bc-color-muted-text` | Text and quiet text |
| `--bc-color-heading` | The heading colour (the text colour in Themes saved before it existed) |
| `--bc-heading-ink` | What headings are coloured with: set only when the heading colour differs from the text. A box in another colour sets it to `currentColor` so its headings match its text |
| `--bc-color-primary`, `--bc-color-on-primary` | Main colour and text on it |
| `--bc-color-link` | Links and focus outlines |
| `--bc-font-heading`, `--bc-font-body` | Font stacks |
| `--bc-space-1` … `--bc-space-6` | Spacing: 1, 2, 3, 4, 6 and 8 times the spacing step |
| `--bc-radius` | Corner radius |
| `--bc-heading-weight` | `700` or `400`: headings bold or in the heading font's regular weight |
| `--bc-heading-case` | `uppercase` or `none`: headings in capitals or as typed |
| `--bc-content-width` | The widest the content column grows (1200px unless the Theme says otherwise) |
| `--bc-button-background`, `--bc-button-text`, `--bc-button-border` | Set by the button style (solid or outline) |

A new Site starts with plain greyscale tokens (`WIREFRAME_TOKENS` in `src/themes/tokens.ts`: white, near-black text, mid-grey quiet text, the platform's fonts, square corners) as its published Theme version 1, so until its look is designed it shows as a true wireframe (ADR 0014). Sites made before then keep the tokens they had. Component base CSS adds no colour of its own: every colour comes from a token, at most mixed with `transparent` (a test checks each Component).

Saving a Theme is refused when a text colour falls below WCAG AA contrast (4.5:1) against its background (ADR 0006): text on the page, content and panel backgrounds, quiet text, links, text on the main colour, and the main colour itself for outline buttons.

## Wireframes

New Sites are built from a Site wireframe and a Page wireframe for each Page (ADR 0014, `src/wireframes/`): data only, from library Components with ordinary settings, and no CSS of their own. The Site wireframes differ in the Header's Arrangement setting (`.c-header--centred`, `--side`, `--over-hero`, `--menu`); Page wireframes differ in which Components they hold and their settings. So any Page can try another wireframe and keep the Site's look. `tests/e2e/wireframes.test.ts` checks every wireframe with axe (WCAG 2.2 AA) and Sample content at 1280px and 390px wide, with the greyscale tokens and no custom CSS.

## Layout primitives (public contract)

Every Site wireframe and Page wireframe (ADR 0014) is arranged with these few intrinsic layouts, after [Every Layout](https://every-layout.dev/layouts). Each reflows by itself with no breakpoints, down to a 320px screen, and each is layout only: no colour, font, border or shadow, so the whole look stays in the Site's custom CSS (ADR 0011). They come first in the `components` layer (`src/themes/layout-primitives.ts`), so Component CSS and custom CSS build on them. Custom CSS tunes one through its custom properties, set on the element itself or any parent, such as `.c-news-list { --bc-grid-min: 20rem; }`.

| Primitive | Class | Arranges | Tuned by |
|---|---|---|---|
| Stack | `.bc-stack` | Its children one above another, with even space between them | `--bc-stack-space`: The space between children (default the third spacing step) |
| Cluster | `.bc-cluster` | Its children side by side, wrapping onto more rows as they need to (such as links or tags) | `--bc-cluster-space`: The space between children (default the second spacing step)<br>`--bc-cluster-justify`: How each row lines up: flex-start (default), center, flex-end or space-between |
| Sidebar | `.bc-sidebar` | Two children side by side, the first a narrow sidebar, the second taking the rest; one above the other when the second would be under half the width | `--bc-sidebar-width`: The sidebar's width when side by side (default 20rem)<br>`--bc-sidebar-space`: The space between them (default the third spacing step) |
| Switcher | `.bc-switcher` | Its children in one row of equal columns, or all one above another when the row is narrower than the threshold | `--bc-switcher-threshold`: The row width below which they stack (default 40rem)<br>`--bc-switcher-space`: The space between them (default the third spacing step) |
| Grid | `.bc-grid` | Its children in as many equal columns as fit, each at least the minimum width (or the whole row on narrow screens) | `--bc-grid-min`: The narrowest a column may be (default 16rem)<br>`--bc-grid-space`: The space between them (default the third spacing step) |
| Cover | `.bc-cover` | At least a set height, its `.bc-cover__center` child centred down it and any others at its top and foot | `--bc-cover-height`: The least height (default 80vh)<br>`--bc-cover-space`: The space round its children (default the third spacing step) |
| Reel | `.bc-reel` | Its children in one row that scrolls sideways (markup using it gives it `tabindex="0"`, a role and a label, so keyboard users can scroll it) | `--bc-reel-item-width`: Each child's width (default 16rem, never wider than the reel)<br>`--bc-reel-space`: The space between them (default the third spacing step) |
| Center | `.bc-center` | Its contents in a column no wider than a measure, centred, with space at either side on narrow screens | `--bc-center-max`: The column's widest (default the Theme's content width)<br>`--bc-center-gutter`: The space at either side (default the third spacing step) |

## Class names (public contract)

Custom CSS targets these class names. Each Component declares its own in `classNames` in its definition, the Look screen's Edit the CSS page (under Advanced) lists them for Designers, and a test checks every one is listed here. Never rename one once released; add a new name and keep the old one working.

| Selector | Styles |
|---|---|
| `.bc-button` | Any button or button-style link (from the Theme's button style) |
| `.bc-pager` | Page links under any paged list (a `nav`, a flex row, holding an optional `.bc-pager__summary` then a `ul`; the current page has `aria-current="page"`) |
| `.bc-pager__summary` | Words before a list's page links, such as "Page 2 of 3 · 41 shows" (lists set to show the count, with page links above) |
| `.bc-list-summary` | The same page count above a list whose page links are below it |
| `.bc-visually-hidden` | Text for screen readers only |
| `.bc-skip-link` | The Skip to content link, first on every Page, shown when focused |
| `.bc-consent` | The cookie banner, at the top of every Page until the visitor chooses (a region landmark) |
| `.bc-consent__title` | The cookie banner's heading |
| `.bc-consent__choices` | The cookie banner's two buttons |
| `.bc-cookie-settings` | The Cookie settings link after every Page, to change the cookie choice |
| `.bc-legal-links`, `.bc-legal-links__items` | After a Page shown without the Site frame: links to the privacy notice, accessibility statement and cookie settings |
| `.bc-preview-note` | In private previews only: which Home takeovers are booked for the home Page or this Page |
| `.c-section` | Section: the whole band |
| `.c-section--none, .c-section--surface, .c-section--primary` | Section: its background |
| `.c-section--content, .c-section--wide, .c-section--full` | Section: how wide its contents go |
| `.c-section__inner` | Section: its contents |
| `.c-section__heading` | Section: its heading |
| `.c-columns` | Columns: the row of columns |
| `.c-columns--2, .c-columns--3, .c-columns--4` | Columns: how many |
| `.c-columns--equal, .c-columns--wide-first, .c-columns--wide-last, .c-columns--fit-first` | Columns: their widths |
| `.c-columns__column` | Columns: one column |
| `.c-spacer` | Spacer: the empty space |
| `.c-spacer--small, .c-spacer--medium, .c-spacer--large` | Spacer: its size |
| `.c-divider` | Divider: the line |
| `.c-divider--content, .c-divider--wide, .c-divider--full` | Divider: its width |
| `.c-header` | Header: the whole header |
| `.c-header--full` | Header: when it is set to go across the whole screen |
| `.c-header--centred` | Header: arranged as a centred masthead, the logo above a centred row of links |
| `.c-header--side` | Header: arranged as a column down the left of the Page from 64em |
| `.c-header--over-hero` | Header: sitting over the hero picture that starts the Page (only on such Pages) |
| `.c-header--menu` | Header: logo and Menu button only, the links in a full-screen menu at every width |
| `.c-header__inner` | Header: its contents, side by side on wide screens |
| `.c-header__brand` | Header: the logo and name, linking home |
| `.c-header__logo` | Header: the logo |
| `.c-header__name` | Header: the Artist's name |
| `.c-header__nav` | Header: the navigation |
| `.c-header__toggle` | Header: the Menu button on narrow screens |
| `.c-header__links` | Header: the list of links |
| `.c-header__item` | Header: one link's list item |
| `.c-header__item--shop` | Header: the shop link's list item |
| `.c-header__item--search` | Header: the search link's list item |
| `.c-header__link--search` | Header: the search link |
| `.c-header__search-icon` | Header: the search link's magnifying glass |
| `.c-header__search-label` | Header: the search link's word Search (read out only, on wide screens) |
| `.c-header__nav--full-screen` | Header: the navigation when phones get a full-screen menu (its Menu button has [aria-expanded="true"] while open) |
| `.c-header__link` | Header: one link ([aria-current] marks the Page shown) |
| `.c-announcement-bar` | Announcement bar: the whole bar |
| `.c-announcement-bar__message` | Announcement bar: the message |
| `.c-announcement-bar__link` | Announcement bar: its link |
| `.c-announcement-bar__close` | Announcement bar: its Close button, when visitors can close it |
| `.c-footer` | Footer: the whole footer |
| `.c-footer__inner` | Footer: its contents |
| `.c-footer__nav` | Footer: its links |
| `.c-footer__links` | Footer: the list of links |
| `.c-footer__link` | Footer: one link |
| `.c-footer__text` | Footer: the small print |
| `.c-page-content` | Page content: each Page's own Components (the main landmark) |
| `.c-hero-banner` | Hero banner: the whole banner |
| `.c-hero-banner--short, .c-hero-banner--medium, .c-hero-banner--tall, .c-hero-banner--photo` | Hero banner: its height (photo: the picture's own shape) |
| `.c-hero-banner__image` | Hero banner: the picture |
| `.c-hero-banner__panel` | Hero banner: the box holding the heading, text and button |
| `.c-hero-banner__heading` | Hero banner: its heading (a p when set not to be a heading) |
| `.c-hero-banner__text` | Hero banner: its text |
| `.c-hero-banner__button` | Hero banner: its button |
| `.c-hero-banner--fade, .c-hero-banner__fade` | Hero banner: with its fade into the Page, and the fade itself |
| `.c-hero-banner__social` | Hero banner: the box holding the social icons down its right edge |
| `.c-hero-banner__icons` | Hero banner: the list of social icons (a row, a column from 64em) |
| `.c-hero-banner__icons__item` | Hero banner: one social icon |
| `.c-hero-banner__icons__link` | Hero banner: one social icon's link (a circle) |
| `.c-hero-banner__icons__icon` | Hero banner: the icon itself (coloured with currentColor) |
| `.c-hero-banner--vhs` | Hero banner: with the VHS effect ([data-vhs] is on once it draws, off when it can't) |
| `.c-hero-banner__vhs` | Hero banner VHS effect: the moving picture drawn over the still one |
| `.c-hero-banner__featured-row` | Hero banner: the Page-width row holding the featured News post over the bottom of the picture (tablets and wider) |
| `.c-hero-banner__featured` | Hero banner: the featured News post (two thirds of the row) |
| `.c-hero-banner__featured-date` | Hero banner: the featured post's date |
| `.c-hero-banner__featured-title` | Hero banner: the featured post's title, linking to it |
| `.c-hero-banner__featured-summary` | Hero banner: the featured post's summary |
| `.c-breadcrumbs` | Breadcrumbs: the whole bar, with the Back link |
| `.c-breadcrumbs__trail` | Breadcrumbs: the list of links |
| `.c-breadcrumbs__item` | Breadcrumbs: one step (a / comes before every step after the first) |
| `.c-breadcrumbs__link` | Breadcrumbs: a link to Home or a Page above |
| `.c-breadcrumbs__current` | Breadcrumbs: this Page or item |
| `.c-breadcrumbs__back` | Breadcrumbs: the Back link |
| `.c-back-link` | Back link: the paragraph holding it |
| `.c-back-link a` | Back link: the link itself |
| `.c-call-to-action` | Call to action: the whole block |
| `.c-call-to-action--box, .c-call-to-action--none` | Call to action: in a box or plain |
| `.c-call-to-action__inner` | Call to action: the box holding its heading, words and button |
| `.c-call-to-action__heading` | Call to action: its heading |
| `.c-call-to-action__text` | Call to action: its words |
| `.c-call-to-action__action` | Call to action: the paragraph holding the button |
| `.c-call-to-action__button` | Call to action: the button |
| `.c-call-to-action__second` | Call to action: the second link, beside the button |
| `.c-button` | Button: the paragraph holding it |
| `.c-button--start, .c-button--center` | Button: where it sits |
| `.c-button__link` | Button: the button itself |
| `.c-button__link--primary, .c-button__link--secondary` | Button: filled or outline |
| `.c-embed` | Embed: the player's box |
| `.c-embed--spotify, .c-embed--bandcamp, .c-embed--youtube, .c-embed--vimeo` | Embed: which player |
| `.c-embed--compact, .c-embed--standard, .c-embed--tall` | Embed: its player height (Spotify and Bandcamp) |
| `.c-embed__frame` | Embed: the player itself |
| `.c-embed__consent` | Embed: in place of the player until the visitor allows cookies |
| `.c-embed__consent-button` | Embed: the button that allows cookies and shows the player |
| `.c-social-icons` | Social icons: the row of icons |
| `.c-social-icons__item` | Social icons: one icon |
| `.c-social-icons__link` | Social icons: an icon's link (at least 44px square) |
| `.c-social-icons__icon` | Social icons: the icon itself (coloured with currentColor) |
| `.c-link-list` | Link list: the whole column |
| `.c-link-list__heading` | Link list: its heading |
| `.c-link-list__intro` | Link list: the short line under the heading |
| `.c-link-list__items` | Link list: the list of links |
| `.c-link-list__link` | Link list: one link, as a big button |
| `.c-link-list__label` | Link list: what a link says |
| `.c-link-list__detail` | Link list: the smaller line under a link (Listen now, a Gig's date...) |
| `.c-link-list__social` | Link list: the row of social icons |
| `.c-link-list__social__link` | Link list: one social icon's link (at least 44px square) |
| `.c-link-list__social__icon` | Link list: a social icon itself (coloured with currentColor) |
| `.c-countdown` | Countdown: the whole countdown |
| `.c-countdown--over` | Countdown: once the time has come, showing its message |
| `.c-countdown__label` | Countdown: the label above the clock |
| `.c-countdown__clock` | Countdown: the clock |
| `.c-countdown__units` | Countdown: the row of numbers |
| `.c-countdown__unit` | Countdown: one number with its unit |
| `.c-countdown__unit--days, .c-countdown__unit--hours, .c-countdown__unit--minutes, .c-countdown__unit--seconds` | Countdown: which unit |
| `.c-countdown__number` | Countdown: a number |
| `.c-countdown__name` | Countdown: a unit's name under its number |
| `.c-countdown__pause` | Countdown: the Pause button |
| `.c-countdown__message` | Countdown: the message once the time has come |
| `.c-site-search` | Site search: the whole search, form and results |
| `.c-site-search__heading` | Site search: its heading |
| `.c-site-search__form` | Site search: the search form |
| `.c-site-search__label` | Site search: the form's label |
| `.c-site-search__input` | Site search: the search box |
| `.c-site-search__button` | Site search: the Search button |
| `.c-site-search__artist` | Site search: the link to the about Page, when the Artist matches |
| `.c-site-search__summary` | Site search: how many results were found |
| `.c-site-search__results` | Site search: the list of results |
| `.c-site-search__result` | Site search: one result |
| `.c-site-search__title` | Site search: a result's title, linking to it |
| `.c-site-search__meta` | Site search: a result's kind and date |
| `.c-site-search__excerpt` | Site search: a piece of a result's text |
| `.c-site-search__match` | Site search: a matched word in that text (a mark) |
| `.c-site-search__group` | Site search: one group of results, in grouped results |
| `.c-site-search__group-heading` | Site search: a group's heading |
| `.c-search-box` | Search box: the form |
| `.c-search-box__input` | Search box: the search box itself |
| `.c-search-box__button` | Search box: the Search button |
| `.c-social-feed` | Social feed: the whole feed |
| `.c-social-feed--grid` | Social feed: the grid layout |
| `.c-social-feed--row` | Social feed: the row layout (scrolls sideways) |
| `.c-social-feed__heading` | Social feed: its heading |
| `.c-social-feed__items` | Social feed: the list of posts |
| `.c-social-feed__item` | Social feed: one post |
| `.c-social-feed__link` | Social feed: a post's link to Instagram |
| `.c-social-feed__image` | Social feed: a post's image |
| `.c-social-feed__video` | Social feed: the mark on a video's cover image |
| `.c-social-feed__note` | Social feed: the note above Sample posts in previews |
| `.c-mailing-list` | Mailing list sign-up: the whole box |
| `.c-mailing-list__heading` | Mailing list sign-up: its heading |
| `.c-mailing-list__notice` | Mailing list sign-up: the message after signing up |
| `.c-mailing-list__notice--problem` | Mailing list sign-up: that message when it didn't work |
| `.c-mailing-list__form` | Mailing list sign-up: the form |
| `.c-mailing-list__intro` | Mailing list sign-up: the introduction above the form |
| `.c-mailing-list__label` | Mailing list sign-up: the email box's label |
| `.c-mailing-list__error` | Mailing list sign-up: the message when the email address isn't right |
| `.c-mailing-list__row` | Mailing list sign-up: the email box and button together |
| `.c-mailing-list__input` | Mailing list sign-up: the email box |
| `.c-mailing-list__button` | Mailing list sign-up: the button |
| `.c-mailing-list__privacy` | Mailing list sign-up: the note on how the address is used |
| `.c-enquiry-form` | Enquiry form: the whole box |
| `.c-enquiry-form__heading` | Enquiry form: its heading |
| `.c-enquiry-form__notice` | Enquiry form: the message after sending |
| `.c-enquiry-form__notice--problem` | Enquiry form: that message when it wasn't sent |
| `.c-enquiry-form__form` | Enquiry form: the form |
| `.c-enquiry-form__intro` | Enquiry form: the introduction above the questions |
| `.c-enquiry-form__field` | Enquiry form: one question, its label and box |
| `.c-enquiry-form__label` | Enquiry form: a question's label |
| `.c-enquiry-form__optional` | Enquiry form: the "(optional)" after a label |
| `.c-enquiry-form__input` | Enquiry form: an answer box, text area or list |
| `.c-enquiry-form__privacy` | Enquiry form: the note on how answers are used |
| `.c-enquiry-form__button` | Enquiry form: the send button |
| `.c-enquiry-form__preview-note` | Enquiry form: the note in place of the button in a preview |
| `.c-enquiry-form__hint` | Enquiry form: a hint under a question |
| `.c-enquiry-form__choice-hint` | Enquiry form: the hint for the option chosen in a list |
| `.c-enquiry-form__when` | Enquiry form: which choices a question is for (hidden with JavaScript, which hides the question instead) |
| `.c-enquiry-form__count` | Enquiry form: how many characters a long answer has, near its limit |
| `.c-legal-page` | Privacy, cookies or accessibility: the whole page |
| `.c-legal-page--privacy, .c-legal-page--cookies, .c-legal-page--accessibility` | Privacy, cookies or accessibility: which page |
| `.c-legal-page__address` | Privacy, cookies or accessibility: the postal address |
| `.c-legal-page__choice` | Cookies: the buttons that change the visitor's cookie choice |
| `.c-legal-page__updated` | Privacy, cookies or accessibility: when it was last updated |
| `.c-fan-club` | Fan club: the whole fan club box |
| `.c-fan-club__heading` | Fan club: its heading |
| `.c-fan-club__notice` | Fan club: a message after a form, such as “Check your email” |
| `.c-fan-club__form` | Fan club: the join or sign-in form |
| `.c-fan-club__intro` | Fan club: the introduction above the form |
| `.c-fan-club__label` | Fan club: the email box's label |
| `.c-fan-club__error` | Fan club: the message when the email address isn't right |
| `.c-fan-club__input` | Fan club: the email box |
| `.c-fan-club__opt-in` | Fan club: the email sign-up tick box and its wording |
| `.c-fan-club__checkbox` | Fan club: the email sign-up tick box itself |
| `.c-fan-club__button` | Fan club: the form's button (sign in, or sign out) |
| `.c-fan-club__signed-in` | Fan club: what a signed-in Fan sees |
| `.c-fan-club__who` | Fan club: who is signed in |
| `.c-membership-card` | Membership card: the whole box |
| `.c-membership-card__heading` | Membership card: its heading |
| `.c-membership-card__sign-in` | Membership card: the sign-in link signed-out visitors see instead |
| `.c-membership-card__card` | Membership card: the card itself |
| `.c-membership-card__artist` | Membership card: the fan club's name |
| `.c-membership-card__number` | Membership card: the member number |
| `.c-membership-card__label` | Membership card: the words “Member number” |
| `.c-membership-card__email` | Membership card: the Fan's email address |
| `.c-membership-card__since` | Membership card: when they joined |
| `.c-presale-codes` | Presale codes: the whole box |
| `.c-presale-codes__heading` | Presale codes: its heading |
| `.c-presale-codes__sign-in` | Presale codes: the sign-in link signed-out visitors see instead |
| `.c-presale-codes__empty` | Presale codes: the message when there are none |
| `.c-presale-codes__list` | Presale codes: the list of codes |
| `.c-presale-codes__item` | Presale codes: one code |
| `.c-presale-codes__title` | Presale codes: what a code is for |
| `.c-presale-codes__code` | Presale codes: the code itself |
| `.c-presale-codes__details` | Presale codes: a code's details |
| `.c-presale-codes__until` | Presale codes: a code's last day |
| `.c-presale-codes__link` | Presale codes: the button to use a code |
| `.c-fan-invite` | Invite a friend: the whole box |
| `.c-fan-invite__heading` | Invite a friend: its heading |
| `.c-fan-invite__sign-in` | Invite a friend: the sign-in link signed-out visitors see instead |
| `.c-fan-invite__form` | Invite a friend: the form |
| `.c-fan-invite__notice` | Invite a friend: the message after sending |
| `.c-fan-invite__label` | Invite a friend: the email box's label |
| `.c-fan-invite__error` | Invite a friend: the message when the address isn't right |
| `.c-fan-invite__input` | Invite a friend: the email box |
| `.c-fan-invite__button` | Invite a friend: the Send invitation button |
| `.c-audio-player` | Audio player: the whole player ([data-playing] while it plays) |
| `.c-audio-player__now` | Audio player: the track and Release shown |
| `.c-audio-player__title` | Audio player: the track's title |
| `.c-audio-player__release` | Audio player: the Release it is from |
| `.c-audio-player__controls` | Audio player: the previous, play/pause and next buttons |
| `.c-audio-player__button` | Audio player: each of those buttons |
| `.c-audio-player__play` | Audio player: the play/pause button |
| `.c-audio-player__previous, .c-audio-player__next` | Audio player: the previous and next track buttons |
| `.c-audio-player__seek` | Audio player: the position slider with the times either side |
| `.c-audio-player__time` | Audio player: the time played and the track's length |
| `.c-audio-player__slider` | Audio player: the position and volume sliders |
| `.c-audio-player__volume` | Audio player: the volume slider and its icon |
| `.c-fan-stories` | Fan stories: the whole list and form |
| `.c-fan-stories__heading` | Fan stories: its heading |
| `.c-fan-stories__empty` | Fan stories: the message when there are none yet |
| `.c-fan-stories__list` | Fan stories: the list of stories |
| `.c-fan-stories__story` | Fan stories: one story |
| `.c-fan-stories__title` | Fan stories: a story's title |
| `.c-fan-stories__meta` | Fan stories: who wrote it, its gig and date |
| `.c-fan-stories__body` | Fan stories: a paragraph of a story |
| `.c-fan-stories__photos` | Fan stories: a story's photos |
| `.c-fan-stories__photo` | Fan stories: one photo |
| `.c-fan-stories__sign-in` | Fan stories: the sign-in link signed-out visitors see instead of the form |
| `.c-fan-stories__form` | Fan stories: the form to send a story |
| `.c-fan-stories__form-heading` | Fan stories: the form's heading |
| `.c-fan-stories__notice` | Fan stories: the message after sending |
| `.c-fan-stories__error` | Fan stories: the message when something in the form isn't right |
| `.c-fan-stories__label` | Fan stories: a form label |
| `.c-fan-stories__input` | Fan stories: a form box (text, story, gig, photo description) |
| `.c-fan-stories__photo-field` | Fan stories: one photo's file and description in the form |
| `.c-fan-stories__button` | Fan stories: the Send story button |
| `.c-rich-text` | Rich text: the whole block of text |
| `.c-rich-text--content` | The block of text, lined up with the Page's other Components |
| `.c-rich-text :is(h1, h2, h3, h4, h5, h6)` | Rich text: its headings |
| `.c-rich-text p` | Rich text: its paragraphs |
| `.c-rich-text :is(ul, ol)` | Rich text: its lists, written as lines starting `- ` or `1. ` |
| `.c-rich-text blockquote` | Rich text: its quotes, written as lines starting `> ` |
| `.c-rich-text figure` | Rich text: its photos from the media library, with the caption below |
| `.c-rich-text a` | Rich text: its links, written `[the words](address)` |
| `.c-image` | Image: the figure holding the image and caption |
| `.c-image--content, .c-image--wide, .c-image--full` | Image: its width setting |
| `.c-image img` | Image: the image itself |
| `.c-image figcaption` | Image: the caption |
| `.c-news-list` | Paged news list: the whole list, with its heading and page links |
| `.c-news-list--list, .c-news-list--cards, .c-news-list--headlines, .c-news-list--rows` | Paged news list: its layout setting |
| `.c-news-list--with-lead` | Paged news list: a list whose first page is led by posts in columns |
| `.c-news-list__lead` | Paged news list: the columns of posts leading the first page |
| `.c-news-list__column` | Paged news list: one column of leading posts |
| `.c-news-list__thumb` | Paged news list: the frame of a post's small cover beside its words (rows layout); --c-news-list-thumb-shape is the photo's own shape, within limits |
| `.c-news-list__thumb img` | Paged news list: a post's small cover in its frame |
| `.c-news-list__text` | Paged news list: a post's date, title and summary beside its cover (rows layout) |
| `.c-news-list__heading` | Paged news list: its heading |
| `.c-news-list__items` | Paged news list: the list of posts |
| `.c-news-list__item` | Paged news list: one post |
| `.c-news-list__cover` | Paged news list: a post's cover image (cards layout) |
| `.c-news-list__title` | Paged news list: a post's title, linking to it |
| `.c-news-list__date` | Paged news list: a post's date, and its author when shown |
| `.c-news-list__author` | Paged news list: a post's author (By and the name) |
| `.c-news-list__summary` | Paged news list: a post's summary |
| `.c-news-list__empty` | Paged news list: shown when there is no news |
| `.c-news-latest` | Latest news strip: the whole strip |
| `.c-news-latest__heading` | Latest news strip: its heading |
| `.c-news-latest__items` | Latest news strip: the row of posts (row layout) |
| `.c-news-latest__item` | Latest news strip: one post |
| `.c-news-latest__cover` | Latest news strip: a post's cover image |
| `.c-news-latest__title` | Latest news strip: a post's title, linking to it |
| `.c-news-latest__date` | Latest news strip: a post's date, and its author when shown |
| `.c-news-latest__author` | Latest news strip: a post's author (By and the name) |
| `.c-news-latest__more` | Latest news strip: the link to all the news |
| `.c-news-latest--row, .c-news-latest--boxes` | Latest news strip: its layout setting |
| `.c-news-latest__boxes` | Latest news strip: the columns of boxes (boxes layout) |
| `.c-news-latest__column` | Latest news strip: one column of boxes |
| `.c-news-latest__column--featured` | Latest news strip: the featured post's box, shown on phones only |
| `.c-news-latest__item--featured` | Latest news strip: the featured post in the row layout, shown on phones only |
| `.c-news-latest__item--wide-only` | Latest news strip: a box past the first three, left off phones |
| `.c-news-latest__summary` | Latest news strip: a post's summary (boxes layout) |
| `.c-news-post-header` | News post title (Detail layout): the title, date and tags together |
| `.c-news-post-header--byline-first` | With the date and author above the title |
| `.c-news-post-header h1` | News post title: the post's title |
| `.c-news-post-header__date` | News post title: its date, and its author when shown |
| `.c-news-post-header__author` | News post title: its author (By and the name) |
| `.c-news-post-header__tags` | News post title: its list of tags |
| `.c-news-post-cover` | News post cover image (Detail layout): the figure holding it |
| `.c-news-post-cover--content, .c-news-post-cover--wide, .c-news-post-cover--full, .c-news-post-cover--beside` | News post cover image: its width setting |
| `.c-news-post-cover img` | News post cover image: the image itself |
| `.c-news-post-body` | News post text (Detail layout): the post's text |
| `.c-news-post-body__summary` | News post text: its summary, when shown first |
| `.c-news-post-body :is(h1, h2, h3, h4, h5, h6)` | News post text: headings in the text |
| `.c-news-post-body p` | News post text: paragraphs in the text |
| `.c-gig-upcoming` | Upcoming gig list: the whole list |
| `.c-gig-upcoming__heading` | Upcoming gig list: its heading |
| `.c-gig-upcoming__items` | Upcoming gig list: the list of Gigs |
| `.c-gig-upcoming__item` | Upcoming gig list: one Gig |
| `.c-gig-upcoming__date` | Upcoming gig list: a Gig's date |
| `.c-gig-upcoming__venue` | Upcoming gig list: its venue, linking to the Gig |
| `.c-gig-upcoming__place` | Upcoming gig list: its city and country |
| `.c-gig-upcoming__support` | Upcoming gig list: its support acts |
| `.c-gig-upcoming__tickets` | Upcoming gig list: a Gig's ticket button |
| `.c-gig-upcoming__status` | Upcoming gig list: a Gig's status when not on sale (sold out, cancelled...) |
| `.c-gig-upcoming__status--sold-out, .c-gig-upcoming__status--cancelled` | Upcoming gig list: one status (also --tickets-soon, --free, --postponed, --on-sale) |
| `.c-gig-upcoming__empty` | Upcoming gig list: shown when no Gigs are announced |
| `.c-gig-upcoming__more` | Upcoming gig list: the link to all Gigs, after the list |
| `.c-gig-upcoming__items--stacked, .c-gig-upcoming__items--line` | Upcoming gig list: the list in its chosen layout |
| `.c-gig-upcoming__table` | Upcoming gig list, table layout: the table (each row a .c-gig-upcoming__item, its date the row's th) |
| `.c-gig-upcoming__line` | Upcoming gig list, one-line layout: a Gig's date, place and status (status in .c-gig-upcoming__status) |
| `.c-gig-upcoming__dash` | Upcoming gig list, one-line layout: the dash after the date (hidden in narrow lists) |
| `.c-gig-upcoming__where` | Upcoming gig list, one-line layout: venue, city and country |
| `.c-gig-next` | Next gig banner: the whole banner |
| `.c-gig-next__heading` | Next gig banner: its label |
| `.c-gig-next__date` | Next gig banner: the date and time |
| `.c-gig-next__venue` | Next gig banner: the venue and city, linking to the Gig |
| `.c-gig-next__tickets` | Next gig banner: the ticket button |
| `.c-gig-next__status` | Next gig banner: the status when not on sale |
| `.c-gig-next__status--sold-out` | Next gig banner: one status (also --tickets-soon, --free, --on-sale) |
| `.c-gig-archive` | Paged gig archive: the whole list |
| `.c-gig-archive__heading` | Paged gig archive: its heading |
| `.c-gig-archive__items` | Paged gig archive: the list of Gigs |
| `.c-gig-archive__item` | Paged gig archive: one Gig |
| `.c-gig-archive__date` | Paged gig archive: a Gig's date |
| `.c-gig-archive__venue` | Paged gig archive: its venue, linking to the Gig |
| `.c-gig-archive__place` | Paged gig archive: its city and country |
| `.c-gig-archive__support` | Paged gig archive: its support acts |
| `.c-gig-archive__filters` | Paged gig archive: the year and venue filters |
| `.c-gig-archive__count` | Paged gig archive: how many Gigs match, and which page (unless set to show the page count) |
| `.c-gig-archive__items--stacked, .c-gig-archive__items--line` | Paged gig archive: the list in its chosen layout |
| `.c-gig-archive__table` | Paged gig archive, table layout: the table (each row a .c-gig-archive__item, its date the row's th) |
| `.c-gig-archive__line` | Paged gig archive, one-line layout: a Gig's date, place and status (status in .c-gig-archive__status) |
| `.c-gig-archive__dash` | Paged gig archive, one-line layout: the dash after the date (hidden in narrow lists) |
| `.c-gig-archive__where` | Paged gig archive, one-line layout: venue, city and country |
| `.c-gig-archive__status` | Paged gig archive, one-line layout: a Gig's status when it wasn't played as planned (cancelled, postponed...) |
| `.c-gig-archive__empty` | Paged gig archive: the words shown when there are no past Gigs |
| `.c-gig-on-this-day` | On this day: the whole block |
| `.c-gig-on-this-day__heading` | On this day: its heading |
| `.c-gig-on-this-day__items` | On this day: the list of Gigs |
| `.c-gig-on-this-day__item` | On this day: one Gig |
| `.c-gig-on-this-day__date` | On this day: a Gig's date |
| `.c-gig-on-this-day--years` | On this day, year-first layout: the whole block |
| `.c-gig-on-this-day__year` | On this day, year-first layout: the year |
| `.c-gig-on-this-day__ago` | On this day, year-first layout: how long ago, and what was played |
| `.c-gig-on-this-day__what` | On this day, year-first layout: the Artist and where they played |
| `.c-gig-header` | Gig venue and date (Detail layout): the whole header |
| `.c-gig-header h1` | Gig venue and date: the venue |
| `.c-gig-header__date` | Gig venue and date: the date and time |
| `.c-gig-header__place` | Gig venue and date: the city and country |
| `.c-gig-header__tickets` | Gig venue and date: the ticket button |
| `.c-gig-header__status` | Gig venue and date: the status when not on sale |
| `.c-gig-header__status--sold-out, .c-gig-header__status--cancelled` | Gig venue and date: one status (also --tickets-soon, --free, --postponed, --on-sale) |
| `.c-gig-support` | Gig support acts (Detail layout): the whole block |
| `.c-gig-support h2` | Gig support acts: its heading |
| `.c-gig-support ul` | Gig support acts: the list of acts |
| `.c-gig-setlist` | Gig set list (Detail layout): the whole block |
| `.c-gig-setlist h2` | Gig set list: its heading |
| `.c-gig-setlist ol` | Gig set list: the numbered songs |
| `.c-gig-gallery` | Gig photo gallery link (Detail layout): the link's paragraph |
| `.c-release-discography` | Discography grid: the whole block |
| `.c-release-discography__heading` | Discography grid: its heading |
| `.c-release-discography__filter` | Discography grid: the visitor's choice of kind |
| `.c-release-discography__group` | Discography grid: one kind's Releases, when grouped |
| `.c-release-discography__group-heading` | Discography grid: a group's heading, such as Albums |
| `.c-release-discography__items` | Discography grid: the grid of Releases |
| `.c-release-discography__item` | Discography grid: one Release |
| `.c-release-discography__artwork` | Discography grid: a Release's artwork |
| `.c-release-discography__title` | Discography grid: its title, linking to the Release |
| `.c-release-discography__meta` | Discography grid: its kind and year (or release date, when still to come) |
| `.c-release-discography__empty` | Discography grid: shown when there are no Releases |
| `.c-release-discography--grid, .c-release-discography--compact, .c-release-discography--text` | Discography grid: its layout setting |
| `.c-release-discography__text` | Discography grid: a Release's kind, year, label and title (beside its artwork in the compact layout) |
| `.c-release-discography__more` | Discography grid: the link after the Releases |
| `.c-release-latest` | Latest release banner: the whole banner |
| `.c-release-latest__artwork` | Latest release banner: the artwork |
| `.c-release-latest__text` | Latest release banner: everything beside the artwork |
| `.c-release-latest__heading` | Latest release banner: its label |
| `.c-release-latest__title` | Latest release banner: the title, linking to the Release |
| `.c-release-latest__meta` | Latest release banner: its kind and release date |
| `.c-release-latest__button` | Latest release banner: the Listen (or Pre-save) button |
| `.c-release-links` | Streaming links: the whole block |
| `.c-release-links__heading` | Streaming links: its heading |
| `.c-release-links__main` | Streaming links: the Listen (smart link) or Pre-save button |
| `.c-release-links__services` | Streaming links: the list of services |
| `.c-release-links__service` | Streaming links: one service's link |
| `.c-release-links__service--spotify, .c-release-links__service--bandcamp` | Streaming links: one service (also --apple-music, --youtube-music, --amazon-music, --tidal, --deezer, --soundcloud) |
| `.c-release-links__buy` | Streaming links: where to buy |
| `.c-release-links--players` | Streaming links: set to show players |
| `.c-release-links__players` | Streaming links: the player buttons and the open player |
| `.c-release-links__players-label` | Streaming links: the words above the player buttons |
| `.c-release-links__player-buttons` | Streaming links: the list of player buttons |
| `.c-release-links__player-button` | Streaming links: one service's player button (aria-pressed when its player is open) |
| `.c-release-links__player-icon` | Streaming links: a service's icon on its button |
| `.c-release-links__player` | Streaming links: where the open player shows |
| `.c-release-links__consent` | Streaming links: in place of the player until the visitor allows cookies |
| `.c-release-links__consent-button` | Streaming links: the button that allows cookies and shows the player |
| `.c-release-header` | Release title and date (Detail layout): the whole header |
| `.c-release-header h1` | Release title and date: the title |
| `.c-release-header__meta` | Release title and date: its kind and release date |
| `.c-release-header__label` | Release title and date: the record label |
| `.c-release-header--meta-first` | Release title and date: with its kind, year and label in one line above the title |
| `.c-release-artwork` | Release artwork (Detail layout): the figure holding it |
| `.c-release-artwork--half, .c-release-artwork--content, .c-release-artwork--square` | Release artwork: its width setting |
| `.c-release-artwork img` | Release artwork: the image itself |
| `.c-release-tracklist` | Release tracklist (Detail layout): the whole block |
| `.c-release-tracklist h2` | Release tracklist: its heading |
| `.c-release-tracklist__tracks` | Release tracklist: the numbered tracks |
| `.c-release-tracklist__track` | Release tracklist: one track |
| `.c-release-tracklist__title` | Release tracklist: a track's title, linking to its Song |
| `.c-release-tracklist__length` | Release tracklist: a track's length |
| `.c-release-tracklist__lyrics` | Release tracklist: a track's lyrics, opened by the visitor |
| `.c-release-tracklist--numbered` | Release tracklist: set to show each track's number |
| `.c-release-tracklist__number` | Release tracklist: a track's number |
| `.c-release-tracklist__audio` | Release tracklist: a track's play button, clip note and time played |
| `.c-release-tracklist__play` | Release tracklist: a track's play/pause button ([data-playing] while it plays) |
| `.c-release-tracklist__clip` | Release tracklist: the Clip note on tracks whose audio is a clip |
| `.c-release-tracklist__progress` | Release tracklist: time played of the track loaded |
| `.c-release-story` | Release story (Detail layout): the whole text |
| `.c-release-story h2` | Release story: its heading, and headings in the text |
| `.c-release-credits` | Release credits (Detail layout): the whole block |
| `.c-release-credits h2` | Release credits: its heading |
| `.c-release-credits__personnel` | Release credits: the people and their roles |
| `.c-release-credits__personnel dt` | Release credits: a person's name |
| `.c-release-credits__personnel dd` | Release credits: their role |
| `.c-release-credits__text` | Release credits: the other credits |
| `.c-photo-gallery` | Photo gallery: the whole gallery |
| `.c-photo-gallery--grid, .c-photo-gallery--masonry, .c-photo-gallery--carousel, .c-photo-gallery--rows` | Photo gallery: its layout setting |
| `.c-photo-gallery__heading` | Photo gallery: its heading |
| `.c-photo-gallery__items` | Photo gallery: the photos; in rows, --c-photo-gallery-row-height sets the rows' height (12rem) |
| `.c-photo-gallery__item` | Photo gallery: one photo, with its caption; in rows, --c-photo-gallery-ratio is the photo's own shape (width over height) |
| `.c-photo-gallery__scroller` | Photo gallery: the carousel's sideways-scrolling region |
| `.c-photo-gallery__open` | Photo gallery: the link opening a photo larger |
| `.c-photo-gallery__credit` | Photo gallery: who took a photo |
| `.c-photo-gallery__lightbox` | Photo gallery: one photo opened larger |
| `.c-photo-gallery__lightbox-nav` | Photo gallery: the Previous, Next and Close buttons of the larger view |
| `.c-photo-gallery__close` | Photo gallery: the Close button of the larger view |
| `.c-photo-gallery--captions-over` | Photo gallery: captions over the photos |
| `.c-photo-gallery__lightbox-title` | Photo gallery: the gallery's title in the larger view |
| `.c-photo-gallery__lightbox-thumbnails` | Photo gallery: the small photos to pick from in the larger view |
| `.c-photo-gallery__lightbox-thumbnail` | Photo gallery: one small photo in the larger view (aria-current on the one shown) |
| `.c-photo-gallery__empty` | Photo gallery: shown when the gallery has no photos yet |
| `.c-photo-gallery-list` | Photo gallery list: the whole list |
| `.c-photo-gallery-list__heading` | Photo gallery list: its heading |
| `.c-photo-gallery-list__items` | Photo gallery list: the grid of galleries |
| `.c-photo-gallery-list__item` | Photo gallery list: one gallery |
| `.c-photo-gallery-list__cover` | Photo gallery list: a gallery's cover |
| `.c-photo-gallery-list__title` | Photo gallery list: its title, linking to the gallery |
| `.c-photo-gallery-list__meta` | Photo gallery list: its date and photo count |
| `.c-photo-gallery-list__empty` | Photo gallery list: shown when there are no galleries |
| `.c-photo-gallery-list--plain, .c-photo-gallery-list--cards, .c-photo-gallery-list--list` | Photo gallery list: its layout setting |
| `.c-photo-gallery-list__item--feature` | Photo gallery list: the featured first gallery (Feature the first gallery) |
| `.c-photo-gallery-list__previews` | Photo gallery list: the small previews under a cover |
| `.c-photo-gallery-list__preview` | Photo gallery list: one small preview |
| `.c-photo-gallery-list__more` | Photo gallery list: how many more there are, after the previews |
| `.c-photo-gallery-header` | Photo gallery title and date (Detail layout): the whole header |
| `.c-photo-gallery-header h1` | Photo gallery title and date: the title |
| `.c-photo-gallery-header__meta` | Photo gallery title and date: its date and photo count |
| `.c-photo-gallery-header__description` | Photo gallery title and date: the gallery's description |
| `.c-photo-gallery-header--meta-first` | Photo gallery title and date: with the date and count above the title |
| `.c-video-gallery` | Video gallery: the whole gallery |
| `.c-video-gallery--list, .c-video-gallery--grid, .c-video-gallery--posters` | Video gallery: its layout setting |
| `.c-video-gallery__heading` | Video gallery: its heading |
| `.c-video-gallery__items` | Video gallery: the videos |
| `.c-video-gallery__item` | Video gallery: one video, with its title and description |
| `.c-video-gallery__frame` | Video gallery: the 16:9 box holding a player |
| `.c-video-gallery__player` | Video gallery: a player (YouTube, Vimeo or the browser's own), or a sample video's grey still in previews |
| `.c-video-gallery__title` | Video gallery: a video's title |
| `.c-video-gallery__date` | Video gallery: a video's date |
| `.c-video-gallery__description` | Video gallery: a video's description |
| `.c-video-gallery__watch` | Video gallery: the link to watch on YouTube or Vimeo |
| `.c-video-gallery__consent` | Video gallery: in place of the player until the visitor allows cookies |
| `.c-video-gallery__consent-button` | Video gallery: the button that allows cookies and shows the player |
| `.c-video-gallery__poster` | Video gallery: the 16:9 poster that plays the video (a still, not a link, for sample videos in previews) |
| `.c-video-gallery__image` | Video gallery: the poster's still (YouTube videos) |
| `.c-video-gallery__play` | Video gallery: the round play mark on the poster |
| `.c-video-gallery__dialog` | Video gallery: the pop-up player |
| `.c-video-gallery__dialog-body` | Video gallery: the pop-up's player and Close button |
| `.c-video-gallery__close` | Video gallery: the pop-up's Close button |
| `.c-video-gallery__empty` | Video gallery: shown when the gallery has no videos yet |
| `.c-video-gallery-list` | Video gallery list: the whole list |
| `.c-video-gallery-list__heading` | Video gallery list: its heading |
| `.c-video-gallery-list__items` | Video gallery list: the grid of galleries |
| `.c-video-gallery-list__item` | Video gallery list: one gallery |
| `.c-video-gallery-list__cover` | Video gallery list: a gallery's cover |
| `.c-video-gallery-list__title` | Video gallery list: its title, linking to the gallery |
| `.c-video-gallery-list__meta` | Video gallery list: its date and video count |
| `.c-video-gallery-list__description` | Video gallery list: its description |
| `.c-video-gallery-list__empty` | Video gallery list: shown when there are no galleries |
| `.c-video-gallery-list--plain, .c-video-gallery-list--cards, .c-video-gallery-list--list` | Video gallery list: its layout setting |
| `.c-video-gallery-list__item--feature` | Video gallery list: the featured first gallery (Feature the first gallery) |
| `.c-video-gallery-list__previews` | Video gallery list: the small previews under a cover |
| `.c-video-gallery-list__preview` | Video gallery list: one small preview |
| `.c-video-gallery-list__more` | Video gallery list: how many more there are, after the previews |
| `.c-video-gallery-header` | Video gallery title and date (Detail layout): the whole header |
| `.c-video-gallery-header h1` | Video gallery title and date: the title |
| `.c-video-gallery-header__meta` | Video gallery title and date: its date and video count |
| `.c-video-gallery-header__description` | Video gallery title and date: the gallery's description |
| `.c-video-gallery-header--meta-first` | Video gallery title and date: with the date and count above the title |
| `.c-video-picks` | Picked videos: the whole section |
| `.c-video-picks__head` | Picked videos: the heading with the link to all videos |
| `.c-video-picks__heading` | Picked videos: its heading |
| `.c-video-picks__more` | Picked videos: the link to all videos |
| `.c-video-picks__items` | Picked videos: the grid of videos |
| `.c-video-picks__item` | Picked videos: one video, with its title, date and description |
| `.c-video-picks__poster` | Picked videos: the 16:9 poster that plays the video (a still, not a link, for sample videos in previews) |
| `.c-video-picks__image` | Picked videos: the poster's still (YouTube videos) |
| `.c-video-picks__play` | Picked videos: the round play mark on the poster |
| `.c-video-picks__title` | Picked videos: a video's title |
| `.c-video-picks__date` | Picked videos: a video's date |
| `.c-video-picks__description` | Picked videos: a video's description |
| `.c-video-picks__dialog` | Picked videos: the pop-up player |
| `.c-video-picks__dialog-body` | Picked videos: the pop-up's player and Close button |
| `.c-video-picks__frame` | Picked videos: the 16:9 box holding a player |
| `.c-video-picks__player` | Picked videos: a player (YouTube, Vimeo or the browser's own) |
| `.c-video-picks__close` | Picked videos: the pop-up's Close button |
| `.c-video-picks__consent` | Picked videos: in place of the player until the visitor allows cookies |
| `.c-video-picks__consent-button` | Picked videos: the button that allows cookies and shows the player |
| `.c-song-list` | Song list: the whole list |
| `.c-song-list__heading` | Song list: its heading |
| `.c-song-list__items` | Song list: the list of Songs |
| `.c-song-list__item` | Song list: one Song |
| `.c-song-list__title` | Song list: its title, linking to the Song |
| `.c-song-list__writers` | Song list: who wrote it |
| `.c-song-list__empty` | Song list: shown when there are no Songs |
| `.c-song-list--list, .c-song-list--letters` | Song list: its layout setting |
| `.c-song-list__intro` | Song list: the words above the list |
| `.c-song-list__letters` | Song list: the runs by letter (letters layout) |
| `.c-song-list__group` | Song list: one letter's Songs |
| `.c-song-list__letter` | Song list: a letter's heading |
| `.c-song-list__title--no-lyrics` | Song list: a Song without lyrics, not linked (set to link only Songs with lyrics) |
| `.c-song-list__lyrics-link` | Song list: a Song whose lyrics open over the page (its page without JavaScript) |
| `.c-song-list__mark` | Song list: the ♫ marking a Song with lyrics to open |
| `.c-song-list__dialog` | Song list: the lyrics, open over the page |
| `.c-song-list__dialog-panel` | Song list: the box holding the open lyrics |
| `.c-song-list__dialog-head` | Song list: the open lyrics' title, writers and Close button |
| `.c-song-list__dialog-title` | Song list: the open Song's title |
| `.c-song-list__dialog-writers` | Song list: who wrote the open Song |
| `.c-song-list__close` | Song list: the button closing the lyrics |
| `.c-song-list__dialog-lyrics` | Song list: the open Song's lyrics, scrolling |
| `.c-song-list__dialog-foot` | Song list: the link to the open Song's page |
| `.c-song-header` | Song title and writers (Detail layout): the whole header |
| `.c-song-header h1` | Song title and writers: the title |
| `.c-song-header__writers` | Song title and writers: who wrote it |
| `.c-song-header--writers-first` | Song title and writers: with who wrote it above the title |
| `.c-song-notes` | Song notes (Detail layout): the whole text |
| `.c-song-notes h2` | Song notes: its heading, and headings in the text |
| `.c-song-lyrics` | Song lyrics (Detail layout): the whole block |
| `.c-song-lyrics h2` | Song lyrics: its heading |
| `.c-song-lyrics__verse` | Song lyrics: one verse (lines kept) |
| `.c-song-releases` | Song releases (Detail layout): the whole block |
| `.c-song-releases h2` | Song releases: its heading |
| `.c-song-releases__items` | Song releases: the list of Releases |
| `.c-song-releases__item` | Song releases: one Release, linking to its page |
| `.c-song-releases__meta` | Song releases: a Release's kind and year |
| `.c-artist-hero` | Artist hero: the whole banner |
| `.c-artist-hero__image` | Artist hero: the image |
| `.c-artist-hero__text` | Artist hero: the name and short bio |
| `.c-artist-hero h1` | Artist hero: the Artist's name |
| `.c-artist-hero__bio` | Artist hero: the short bio |
| `.c-artist-hero__button` | Artist hero: its button |
| `.c-artist-hero__media` | Artist hero: with a background video, the box holding the image and the video over it |
| `.c-artist-hero__video` | Artist hero: the background video (`[data-playing]` once its first frame shows; until then it is see-through) |
| `.c-artist-hero__pause` | Artist hero: the button over the top corner of the video, Pause video or (while paused) Play video |
| `.c-artist-bio` | Artist bio: the whole bio |
| `.c-artist-bio__heading` | Artist bio: its heading |
| `.c-artist-bio__logo` | Artist bio: the logo |
| `.c-artist-bio__genre` | Artist bio: the genre |
| `.c-artist-bio__short` | Artist bio: the short bio |
| `.c-artist-bio__long` | Artist bio: the long bio |
| `.c-artist-bio--with-photo` | Artist bio: with the Artist's photo beside it |
| `.c-artist-bio__inner` | Artist bio: the photo and the text, side by side (a Sidebar layout primitive) |
| `.c-artist-bio__photo` | Artist bio: the Artist's photo |
| `.c-artist-bio__text` | Artist bio: the text beside the photo |
| `.c-lineup-grid` | Line-up: the whole grid |
| `.c-lineup-grid__heading` | Line-up: its heading |
| `.c-lineup-grid__items` | Line-up: the members |
| `.c-lineup-grid__member` | Line-up: one member |
| `.c-lineup-grid__photo` | Line-up: a member's photo |
| `.c-lineup-grid__name` | Line-up: a member's name |
| `.c-lineup-grid__role` | Line-up: a member's role |
| `.c-lineup-grid__former` | Line-up: marks a former member when showing everyone |
| `.c-lineup-grid__bio` | Line-up: a member's bio |
| `.c-press-quotes` | Press quotes: the whole list |
| `.c-press-quotes__heading` | Press quotes: its heading |
| `.c-press-quotes__items` | Press quotes: the quotes |
| `.c-press-quotes__item` | Press quotes: one quote with its source |
| `.c-press-quotes blockquote` | Press quotes: the quote itself |
| `.c-press-quotes__source` | Press quotes: the outlet (linking to the article) and date |
| `.c-artist-links` | Artist links: the whole list |
| `.c-artist-links--social, .c-artist-links--supporter, .c-artist-links--both` | Artist links: which links it shows |
| `.c-artist-links__heading` | Artist links: its heading |
| `.c-artist-links__items` | Artist links: the links |
| `.c-artist-links__link` | Artist links: one link |
| `.c-press-photos` | Press photos: the whole set |
| `.c-press-photos__heading` | Press photos: its heading |
| `.c-press-photos__items` | Press photos: the photos |
| `.c-press-photos__item` | Press photos: one photo and its download link |
| `.c-press-photos__download` | Press photos: a download link |
| `.c-press-photos__about` | Press photos: the download's type and size in pixels, in its link |
| `.c-press-photos__intro` | Press photos: the introduction above the photos |
| `.c-press-photos__empty` | Press photos: the words shown when there are none |
| `.c-press-photos__figure` | Press photos: a photo with its caption |
| `.c-press-photos__photo-link` | Press photos: a photo that downloads when clicked |
| `.c-press-photos__caption` | Press photos: a photo's caption and credit |
| `.c-press-photos__credit` | Press photos: who to credit for a photo |
| `.c-press-photos--crop` | Press photos: the set, with each photo cropped to 4:3 |
| `.c-tech-rider` | Tech rider: the paragraph holding the download link |
| `.c-tech-rider__about` | Tech rider: the file's type and size, in its link |
| `.c-booking-contact` | Booking contact: the whole block |
| `.c-booking-contact__heading` | Booking contact: its heading |
| `.c-booking-contact__contact` | Booking contact: the name, email and phone |
| `.c-booking-contact__name` | Booking contact: who to contact |
| `.c-downloads` | Downloads: the whole box |
| `.c-downloads__heading` | Downloads: its heading |
| `.c-downloads__items` | Downloads: the list of files |
| `.c-downloads__item` | Downloads: one file |
| `.c-downloads__link` | Downloads: a file's download button |
| `.c-downloads__about` | Downloads: a file's type and size, in its button |

## Custom CSS

The AI site creator writes a Site's CSS (ADR 0011); a Designer can edit it by hand on the Look screen, under Advanced (#298). A hand edit must pass the accessibility check before it is published. It goes into the `custom` layer, so it beats every other layer, and applies only to that Site (each Site's stylesheet is built for it alone). Each save is a Theme version, published, previewed and restored with the tokens.

It is checked on save (`src/themes/custom-css.ts`) and refused, naming the line, if a browser would read it differently from how it looks: an unclosed brace, comment, string or url(), or a string broken across lines (browsers end a string at a line break, which could otherwise close the layer early). It is also refused if it uses `@import`, `@charset` or `@namespace`, points url() anywhere but an https address, data or a path on the Site, contains `<`, or contains `javascript:`, `expression(` or `-moz-binding` (escapes are decoded first). Staff are trusted, so other https addresses (web fonts, images on a CDN) are allowed. A refused attempt is kept for its author to fix and is never served. The CSS is checked again before a Site is served (remembered per distinct CSS), and left out (logged once as `theme.custom_css_skipped`) if it fails, so a broken rule can't escape its layer or take the Site down. A fuzz run against Chromium found no accepted input that leaves its layer.

## Styling one Page or part of a Site

Every Page, Site frame included, is wrapped in a `.bc-page` element (`display: contents`, so it adds no box) carrying hooks from `src/sites/page-hooks.ts`:

| Hook | Names |
|---|---|
| `data-page` | The Page's address, such as `/tour-dates/reviews`; `/` for the home Page. A page of a list (`/news/page/2`) has its Page's address; a Content item's page has its own (`/news/album-out-now`); a preview has the previewed Page's address, or a Detail layout's URL pattern. |
| `data-section` | The address's first part, such as `tour-dates`; empty on the home Page and for patterns that start with a placeholder. |
| `data-item` | On a Content item's page only: its Content type (`news`, `gig`, `release`, `photo-gallery`, `video-gallery`, `song`). |

("Section" here means the part of a Site an address starts with, not the Section Layout Component.) Custom CSS can set a token on these hooks to change it for one Page or part of a Site, header and footer included. The button colours, made from `--bc-color-primary`, are made again on `.bc-page` so they follow; text colour and body font are set again there too. Tokens set on `:root` still reach every Page.

```css
[data-section="tour-dates"] { --bc-color-primary: #cb58a5; --bc-color-link: #e08cc4; }
[data-page="/"] .c-header__logo { filter: none; }
```

The `body` (and so the page background) is outside `.bc-page`; reach it with `body:has(.bc-page[data-section="news"])`. The Look screen's Edit the CSS page lists these hooks above the class names.

## Component CSS rules

- Use only the Component's own `c-<type>` class names (for example `.c-rich-text`, or `c-<type>__part` for its parts) and shared `bc-` classes, and list them in `classNames`. A test checks both.
- Take every colour, font, spacing and radius from a `--bc-*` property; never a fixed value. A test checks that the library's Component CSS has no hex colours.

## Fonts

Themes choose from a fixed list of Google Fonts families (`src/themes/fonts.ts`), loaded from `FONT_CSS_ORIGIN` (default Bunny Fonts, which serves the same catalogue without logging visitors). A library family named in a `font` or `font-family` declaration of the custom CSS (quoted or not) is loaded too, since custom CSS can't import fonts itself: the AI site creator writes fonts this way (ADR 0011). Uploaded fonts come after the media library (#9).
