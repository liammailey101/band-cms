import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentContext } from "./definition";
import { playerConsent } from "./player-consent";
import { describe, expect, it } from "vitest";
import { parseEmbed, streamingPlayer } from "./embeds";
import { Embed, Button, CallToAction, CALL_TO_ACTION_DEFAULTS, HeroBanner, heroBannerComponent } from "./media-blocks";
import type { MediaLookup } from "./media";
import { PageView } from "./page-view";
import { AnnouncementBar, announcementBarComponent, Footer, Header, headerComponent, leadsWithHero, SocialIconList } from "./site-chrome";
import { linkTarget, parseLinkLines } from "./site-links";

/** The Hero banner's own defaults, typed as its props. */
const HERO_DEFAULTS = heroBannerComponent.defaults as Omit<Parameters<typeof HeroBanner>[0], "media">;

const text = (t: string) => ({ type: "rich-text", props: { blocks: [{ type: "paragraph", text: t }] } });

describe("layout Components on a Page", () => {
  it("renders Components inside sections and columns, in their slots", () => {
    const html = renderToStaticMarkup(
      <PageView
        page={{
          title: "Home",
          components: [
            { type: "section", props: { heading: "Tour", background: "surface", width: "wide" } },
            { type: "columns", props: { count: "2", widths: "equal" }, parent: 0, slot: 0 },
            { ...text("Right"), parent: 1, slot: 1 },
            { ...text("Left"), parent: 1, slot: 0 },
            text("After"),
          ],
        }}
      />,
    );
    expect(html).toBe(
      '<a class="bc-skip-link" href="#main">Skip to content</a><main id="main">' +
        '<section class="c-section c-section--surface c-section--wide"><div class="c-section__inner"><h2 class="c-section__heading">Tour</h2>' +
        '<div class="c-columns c-columns--2 c-columns--equal"><div class="c-columns__column"><div class="c-rich-text"><p>Left</p></div></div>' +
        '<div class="c-columns__column"><div class="c-rich-text"><p>Right</p></div></div></div></div></section>' +
        '<div class="c-rich-text"><p>After</p></div></main>',
    );
  });

  it("shows Components saved in a removed column in the last one, and puts any whose holder is not a layout on the Page", () => {
    const html = renderToStaticMarkup(
      <PageView
        page={{
          title: "Home",
          components: [
            { type: "columns", props: { count: "2", widths: "equal" } },
            { ...text("Third"), parent: 0, slot: 2 },
            text("Plain"),
            { ...text("Orphan"), parent: 2, slot: 0 },
            { ...text("Self"), parent: 4, slot: 0 },
          ],
        }}
      />,
    );
    expect(html).toContain('<div class="c-columns__column"></div><div class="c-columns__column"><div class="c-rich-text"><p>Third</p>');
    expect(html).toContain("<p>Orphan</p>");
    expect(html).toContain("<p>Self</p>");
  });

  it("uses the Site frame's page content as the main landmark", () => {
    const html = renderToStaticMarkup(
      <PageView
        page={{
          title: "Home",
          components: [
            { type: "announcement-bar", props: { message: "New single out now", linkLabel: "Listen", link: "/releases" } },
            { type: "page-content", props: {} },
            { ...text("Hello"), parent: 1, slot: 0 },
          ],
        }}
      />,
    );
    expect(html.startsWith('<a class="bc-skip-link" href="#main">Skip to content</a><aside class="c-announcement-bar"')).toBe(true);
    expect(html).toContain('<main id="main" class="c-page-content" tabindex="-1"><div class="c-rich-text"><p>Hello</p></div></main>');
    expect(html.match(/<main/g)).toHaveLength(1);
  });

  it("renders a spacer hidden from screen readers and a divider", () => {
    const html = renderToStaticMarkup(
      <PageView page={{ title: "x", components: [{ type: "spacer", props: { size: "large" } }, { type: "divider", props: { width: "full" } }] }} />,
    );
    expect(html).toContain('<div class="c-spacer c-spacer--large" aria-hidden="true"></div><hr class="c-divider c-divider--full"/>');
  });
});

describe("links Designers type", () => {
  it("takes Site addresses and https addresses, and nothing else", () => {
    expect(linkTarget("/tour")).toEqual({ href: "/tour", external: false });
    expect(linkTarget("/news/archive#2024")).toBeNull();
    expect(linkTarget("/news/archive#y2024")).toEqual({ href: "/news/archive#y2024", external: false });
    expect(linkTarget("#signup")).toEqual({ href: "#signup", external: false });
    expect(linkTarget("https://shop.example.com/merch")).toEqual({ href: "https://shop.example.com/merch", external: true });
    for (const bad of ["javascript:alert(1)", "http://shop.example.com", "//evil.test", "/Tour", "tour", "https://user:pw@x.test", "https://localhost"]) {
      expect(linkTarget(bad)).toBeNull();
    }
  });

  it("reads navigation as one Label | address per line", () => {
    expect(parseLinkLines("Home | /\n\n Tour|/tour \nShop | https://shop.example.com")).toEqual([
      { label: "Home", href: "/", external: false },
      { label: "Tour", href: "/tour", external: false },
      { label: "Shop", href: "https://shop.example.com/", external: true },
    ]);
    expect(parseLinkLines("")).toEqual([]);
    expect(parseLinkLines("Tour /tour")).toBeNull();
    expect(parseLinkLines(" | /tour")).toBeNull();
    expect(parseLinkLines("Bad | javascript:alert(1)")).toBeNull();
  });
});

describe("Site chrome", () => {
  const data = { name: "The Undertones", logo: null, basePath: "/tour", leadsWithHero: false };
  const later = { shopNewTab: false, searchLink: "", phoneMenu: "list", width: "content", arrangement: "bar" } as const;

  it("shows the header's navigation with the current Page marked and the shop link-out last", () => {
    const html = renderToStaticMarkup(
      <Header navigation={"Home | /\nTour | /tour"} shopLabel="Shop" shopLink="https://shop.example.com" showLogo showName {...later} data={data} />,
    );
    expect(html).toContain('<a href="/" class="c-header__brand"><span class="c-header__name">The Undertones</span></a>');
    expect(html).toContain('<nav class="c-header__nav" aria-label="Main">');
    expect(html).toContain('<a href="/tour" class="c-header__link" aria-current="page">Tour</a>');
    expect(html).toContain('<li class="c-header__item c-header__item--shop"><a href="https://shop.example.com/" class="c-header__link">Shop</a>');
    // Until its script runs, every link shows and there is no Menu button.
    expect(html).toContain('data-open="true"');
    expect(html).not.toContain("c-header__toggle");
  });

  it("is arranged as a Site wireframe sets it: a top bar, a centred masthead, a side column, over the hero, or a menu button only", () => {
    const html = (arrangement: "bar" | "centred" | "side" | "over-hero" | "menu", leadsWithHero = false) =>
      renderToStaticMarkup(<Header navigation="Tour | /tour" shopLabel="" shopLink="" showLogo showName {...later} arrangement={arrangement} data={{ ...data, leadsWithHero }} />);
    expect(html("bar")).toContain('<header class="c-header">');
    expect(html("centred")).toContain('<header class="c-header c-header--centred">');
    expect(html("side")).toContain('<header class="c-header c-header--side">');
    expect(html("menu")).toContain('<header class="c-header c-header--menu">');
    // Over the hero only where the Page starts with one; elsewhere an ordinary top bar.
    expect(html("over-hero", true)).toContain('<header class="c-header c-header--over-hero">');
    expect(html("over-hero", false)).toContain('<header class="c-header">');
    // A menu-button header keeps its links in a full-screen menu at every width.
    expect(html("menu")).toContain('class="c-header__nav c-header__nav--full-screen"');
    expect(headerComponent.schema.parse({ ...headerComponent.defaults, arrangement: undefined }).arrangement).toBe("bar");
  });

  it("knows whether the Page it heads starts with a hero, for the Over the hero arrangement", () => {
    const frame = [{ type: "header", parent: null }, { type: "page-content", parent: null }, { type: "footer", parent: null }];
    expect(leadsWithHero([...frame, { type: "artist-hero", parent: 1 }, { type: "news-list", parent: 1 }])).toBe(true);
    expect(leadsWithHero([...frame, { type: "hero-banner", props: { image: "4f0c7a8e-0000-4000-8000-000000000001" }, parent: 1 }])).toBe(true);
    // A Page's plain title band is no picture to sit over.
    expect(leadsWithHero([...frame, { type: "hero-banner", props: { image: "" }, parent: 1 }])).toBe(false);
    expect(leadsWithHero([...frame, { type: "news-list", parent: 1 }, { type: "artist-hero", parent: 1 }])).toBe(false);
    expect(leadsWithHero(frame)).toBe(false);
  });

  it("can go across the whole screen, logo at the far left and menu at the far right", () => {
    const html = (width: "content" | "full") => renderToStaticMarkup(<Header navigation="Tour | /tour" shopLabel="" shopLink="" showLogo showName {...later} width={width} data={data} />);
    expect(html("full")).toContain('<header class="c-header c-header--full">');
    expect(html("content")).toContain('<header class="c-header">');
    expect(headerComponent.css).toMatch(/\.c-header--full \.c-header__inner \{\s*max-width: none;/);
  });

  it("can open the shop in a new tab (saying so), end with a search link, and cover phones with a full-screen menu", () => {
    const html = renderToStaticMarkup(
      <Header
        navigation="Tour | /tour"
        shopLabel="Shop"
        shopLink="https://shop.example.com"
        shopNewTab
        searchLink="/search"
        phoneMenu="full-screen"
        width="content"
        arrangement="bar"
        showLogo
        showName
        data={{ ...data, basePath: "/search" }}
      />,
    );
    expect(html).toContain('<nav class="c-header__nav c-header__nav--full-screen" aria-label="Main">');
    expect(html).toContain(
      '<a href="https://shop.example.com/" class="c-header__link" target="_blank" rel="noopener">Shop<span class="bc-visually-hidden"> (opens in a new tab)</span></a>',
    );
    expect(html).toMatch(
      /<li class="c-header__item c-header__item--search"><a href="\/search" class="c-header__link c-header__link--search" aria-current="page"><svg class="c-header__search-icon"[^>]*aria-hidden="true"[\s\S]*<span class="c-header__search-label">Search<\/span><\/a><\/li><\/ul>/,
    );
  });

  it("reads header and announcement bar settings saved before their newer options", () => {
    expect(headerComponent.schema.parse({ navigation: "", shopLabel: "", shopLink: "", showLogo: true, showName: true })).toMatchObject(later);
    expect(announcementBarComponent.schema.parse({ message: "Hi", linkLabel: "", link: "" })).toMatchObject({ dismissable: false });
  });

  it("names a logo-only header link for screen readers", () => {
    const logo = { id: "x", kind: "image", src: "/m/logo.webp", srcSet: "", alt: "Logo", title: "Logo", width: 10, height: 10 } as never;
    const html = renderToStaticMarkup(<Header navigation="" shopLabel="" shopLink="" showLogo showName={false} {...later} data={{ ...data, logo }} />);
    expect(html).toContain('alt="The Undertones home"');
    expect(html).not.toContain("c-header__name");
    expect(html).not.toContain("<nav");
  });

  it("fills in the footer's year and name", () => {
    const html = renderToStaticMarkup(
      <Footer links="Privacy | /privacy" text="© {year} {name}" showSocial data={{ social: [], year: 2026, name: "The Undertones", group: null }} />,
    );
    expect(html).toContain('<nav class="c-footer__nav" aria-label="Footer">');
    expect(html).toContain('<p class="c-footer__text">© 2026 The Undertones</p>');
  });

  it("hides an empty announcement bar", () => {
    expect(renderToStaticMarkup(<AnnouncementBar message="" linkLabel="" link="" dismissable={false} />)).toBe("");
    const html = renderToStaticMarkup(<AnnouncementBar message="Tour dates added" linkLabel="" link="/tour" dismissable={false} />);
    expect(html).toContain('<a href="/tour" class="c-announcement-bar__link">Find out more</a>');
    expect(html).not.toContain("<script");
  });

  it("keeps a closed announcement hidden before paint, until its message changes, never letting the message end the script", () => {
    const html = renderToStaticMarkup(<AnnouncementBar message="New album </script><b>out" linkLabel="" link="/news" dismissable />);
    const script = /<script>([\s\S]*)<\/script>/.exec(html)![1];
    expect(script).not.toContain("</script");
    expect(script).toContain('localStorage.getItem("bc-announcement-dismissed")===');
    expect(script).toContain("\\u003c/script>\\u003cb>out|/news");
  });

  it("names each social icon for screen readers, with a plain icon for sites it doesn't know", () => {
    const html = renderToStaticMarkup(
      <SocialIconList
        label="Follow us"
        links={[
          { label: "Instagram", url: "https://instagram.com/undertones" },
          { label: "Patreon", url: "https://www.patreon.com/undertones" },
          { label: "Fan forum", url: "https://forum.example.com" },
        ]}
      />,
    );
    expect(html).toContain('<ul class="c-social-icons" aria-label="Follow us">');
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(3);
    expect(html).toContain('<span class="bc-visually-hidden">Patreon</span>');
    expect(html).toContain('<span class="bc-visually-hidden">Fan forum</span>');
  });
});

describe("media Components", () => {
  it("links a button anywhere, such as the band's own shop, and hides it without a label or address", () => {
    expect(renderToStaticMarkup(<Button label="Shop" link="https://shop.example.com" style="primary" align="center" />)).toBe(
      '<p class="c-button c-button--center"><a href="https://shop.example.com/" class="bc-button c-button__link c-button__link--primary">Shop</a></p>',
    );
    expect(renderToStaticMarkup(<Button label="" link="/tour" style="primary" align="start" />)).toBe("");
  });

  it("asks visitors to act with a heading, words and one button, in a box when set to", () => {
    const html = renderToStaticMarkup(
      <CallToAction {...CALL_TO_ACTION_DEFAULTS} heading="Join the club" text={"News and presale codes.\nFree to join."} label="Sign up" link="/club/join" frame="box" />,
    );
    expect(html).toBe(
      '<section class="c-call-to-action c-call-to-action--box"><div class="c-call-to-action__inner">' +
        '<h2 class="c-call-to-action__heading">Join the club</h2>' +
        '<p class="c-call-to-action__text">News and presale codes.<br/>Free to join.</p>' +
        '<p class="c-call-to-action__action"><a href="/club/join" class="bc-button c-call-to-action__button">Sign up</a></p></div></section>',
    );
    expect(renderToStaticMarkup(<CallToAction {...CALL_TO_ACTION_DEFAULTS} frame="none" />)).toBe("");
  });

  it("offers a second link beside the button, and something else to a signed-in Fan", () => {
    const props = {
      ...CALL_TO_ACTION_DEFAULTS,
      label: "Join the club — it's free",
      link: "/club/join",
      secondLabel: "Members: log in",
      secondLink: "/club/join",
      signedInText: "Welcome back —",
      signedInLabel: "Your membership",
      signedInLink: "/club/account",
      frame: "none" as const,
    };
    const out = renderToStaticMarkup(<CallToAction {...props} data={{ signedIn: false }} />);
    expect(out).toContain('<p class="c-call-to-action__action"><a href="/club/join" class="bc-button c-call-to-action__button">Join the club — it&#x27;s free</a><a href="/club/join" class="c-call-to-action__second">Members: log in</a></p>');
    const signedIn = renderToStaticMarkup(<CallToAction {...props} data={{ signedIn: true }} />);
    expect(signedIn).toContain('<p class="c-call-to-action__text">Welcome back —</p>');
    expect(signedIn).toContain('<a href="/club/account" class="bc-button c-call-to-action__button">Your membership</a></p>');
    expect(signedIn).not.toContain("Members: log in");
    // Words alone for signed-in Fans: they keep everyone's button.
    const wordsOnly = renderToStaticMarkup(<CallToAction {...props} signedInLabel="" data={{ signedIn: true }} />);
    expect(wordsOnly).toContain('<p class="c-call-to-action__text">Welcome back —</p>');
    expect(wordsOnly).toContain('<a href="/club/join" class="bc-button c-call-to-action__button">');
    // With nothing set for signed-in Fans, they see what everyone sees, less the link for those not signed in.
    expect(renderToStaticMarkup(<CallToAction {...props} signedInLabel="" signedInText="" data={{ signedIn: true }} />)).toBe(out.replace('<a href="/club/join" class="c-call-to-action__second">Members: log in</a>', ""));
  });

  it("lays a heading and button over a hero banner's picture", () => {
    const media: MediaLookup = () => ({ id: "p", kind: "image", src: "/m/w1200.webp", srcSet: "/m/w1200.webp 1200w", alt: "The band live", title: "Live", width: 1200, height: 800 }) as never;
    const html = renderToStaticMarkup(
      <HeroBanner {...HERO_DEFAULTS} image="p" heading="Teenage Kicks" text="Out now" buttonLabel="Listen" buttonLink="/releases" height="tall" media={media} />,
    );
    expect(html).toContain('alt="The band live"');
    expect(html).toContain('<h1 class="c-hero-banner__heading">Teenage Kicks</h1>');
    expect(html).toContain('<a href="/releases" class="bc-button c-hero-banner__button">Listen</a>');
    expect(html).not.toContain("c-hero-banner__vhs");
    expect(html).not.toContain("style=");
    // The first thing on the Page: fetched first, never left until scrolled to, and sized so nothing shifts.
    const image = /<img class="c-hero-banner__image"[^>]*>/.exec(html)![0];
    expect(image).toMatch(/fetchpriority="high"/i);
    expect(image).not.toContain("loading=");
    expect(image).toContain('width="1200" height="800"');
  });

  it("keeps a hero picture's own shape, with a hidden main heading, a fade and the Artist's social icons", () => {
    const media: MediaLookup = () => ({ id: "p", kind: "image", src: "/m/w1031.webp", alt: "", title: "Hero", width: 1031, height: 218 }) as never;
    const html = renderToStaticMarkup(
      <HeroBanner
        {...HERO_DEFAULTS}
        image="p"
        heading="The Undertones"
        hideHeading
        height="photo"
        fade
        showSocial
        media={media}
        data={{ links: [{ label: "Instagram", url: "https://instagram.com/theundertones" }], featured: null }}
      />,
    );
    expect(html).toContain('<section class="c-hero-banner c-hero-banner--photo c-hero-banner--fade">');
    expect(html).toContain('<h1 class="bc-visually-hidden">The Undertones</h1>');
    expect(html).not.toContain("c-hero-banner__panel");
    expect(html).toContain('<div class="c-hero-banner__fade" aria-hidden="true"></div>');
    expect(html).toContain('<div class="c-hero-banner__social"><ul class="c-hero-banner__icons" aria-label="Follow us">');
    expect(html).toContain('target="_blank" rel="noopener"');
    expect(html).toContain("Instagram (opens in a new tab)");
  });

  it("draws the VHS effect over the picture from its largest copy, and stops it within 5 seconds unless set never to", () => {
    const media: MediaLookup = () => ({ id: "p", kind: "image", src: "/m/w720.webp", srcSet: "/m/w320.webp 320w, /m/w1031.webp 1031w, /m/w720.webp 720w", alt: "", title: "Hero", width: 1031, height: 218 }) as never;
    const html = renderToStaticMarkup(<HeroBanner {...HERO_DEFAULTS} image="p" heading="" height="photo" effect="vhs" media={media} />);
    expect(html).toContain('<section class="c-hero-banner c-hero-banner--photo c-hero-banner--vhs">');
    // The canvas is drawn by script; the plain picture stays for screen readers and search engines.
    expect(html).toContain('<canvas class="c-hero-banner__vhs" aria-hidden="true"></canvas>');
    expect(html).toContain('class="c-hero-banner__image"');
    expect(HERO_DEFAULTS.effectMotion).toBe("settle");
    expect(heroBannerComponent.css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*\.c-hero-banner__vhs \{ display: none; \}/);
    // A banner with no picture has nothing to put the effect on.
    expect(renderToStaticMarkup(<HeroBanner {...HERO_DEFAULTS} heading="Hi" effect="vhs" media={() => null} />)).not.toContain("c-hero-banner__vhs");
  });

  it("reads hero banners saved before the newer settings as having none of them", () => {
    expect(heroBannerComponent.schema.parse({ image: "", heading: "Old", headingLevel: "1", text: "", buttonLabel: "", buttonLink: "", height: "short" })).toMatchObject({
      hideHeading: false,
      effect: "none",
      fade: false,
      showSocial: false,
    });
  });

  it("embeds Spotify, Bandcamp, YouTube and Vimeo players, and nothing else", () => {
    expect(parseEmbed("https://open.spotify.com/intl-de/album/4uLU6hMCjMI75M1A2tKUQC?si=x")?.src).toBe(
      "https://open.spotify.com/embed/album/4uLU6hMCjMI75M1A2tKUQC",
    );
    expect(
      parseEmbed('<iframe style="border: 0;" src="https://bandcamp.com/EmbeddedPlayer/album=1234567/size=large/bgcol=ffffff/tracklist=false/transparent=true/" seamless></iframe>')?.src,
    ).toBe("https://bandcamp.com/EmbeddedPlayer/album=1234567/size=large/bgcol=ffffff/tracklist=false/transparent=true/");
    expect(parseEmbed("https://youtu.be/dQw4w9WgXcQ")?.src).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0");
    expect(parseEmbed("https://vimeo.com/76979871")?.provider).toBe("vimeo");
    for (const bad of ["https://evil.test/embed", "https://bandcamp.com/EmbeddedPlayer/size=large/", "https://open.spotify.com/album/short", "javascript:alert(1)"]) {
      expect(parseEmbed(bad)).toBeNull();
    }
  });

  it("opens a Release's Spotify and Apple Music links in their players, at the heights the old Undertones site used", () => {
    expect(streamingPlayer("spotify", "https://open.spotify.com/album/4uLU6hMCjMI75M1A2tKUQC")).toEqual({ src: "https://open.spotify.com/embed/album/4uLU6hMCjMI75M1A2tKUQC", height: 352 });
    expect(streamingPlayer("spotify", "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC")?.height).toBe(152);
    expect(streamingPlayer("apple-music", "https://music.apple.com/gb/album/the-undertones/1234567")).toEqual({ src: "https://embed.music.apple.com/gb/album/the-undertones/1234567", height: 450 });
    expect(streamingPlayer("apple-music", "https://music.apple.com/gb/album/x/1234567?i=89")?.height).toBe(175);
    expect(streamingPlayer("apple-music", "https://evil.test/gb/album/x/1")).toBeNull();
    expect(streamingPlayer("tidal", "https://tidal.com/album/1")).toBeNull();
  });

  it("titles each embedded player for screen readers", () => {
    const html = renderToStaticMarkup(
      <Embed address="https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" title="" size="compact" data={{ allowed: true, returnPath: "/" }} />,
    );
    expect(html).toContain('title="Spotify player"');
    expect(html).toContain('class="c-embed c-embed--spotify c-embed--compact"');
  });

  it("loads no player until the visitor allows cookies, offering to allow them and come back", () => {
    const html = renderToStaticMarkup(
      <Embed address="https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" title="Teenage Kicks" size="compact" data={{ allowed: false, returnPath: "/music?x=1" }} />,
    );
    expect(html).not.toContain("<iframe");
    expect(html).toContain("This Spotify player sets cookies");
    expect(html).toContain('action="/_consent"');
    expect(html).toContain('name="choice" value="all"');
    expect(html).toContain('name="returnPath" value="/music?x=1"');
    expect(html).toContain('<span class="bc-visually-hidden">: Teenage Kicks</span>');
    expect(html).toContain('href="/cookies"');
  });

  it("brings a visitor who allows a player back to the same page of a paged list, with its filters", () => {
    const context = { basePath: "/news", pageNumber: 3, query: new URLSearchParams("tag=tour"), consent: null } as unknown as ComponentContext;
    expect(playerConsent(context)).toEqual({ allowed: false, returnPath: "/news/page/3?tag=tour" });
    expect(playerConsent({ ...context, basePath: "/", pageNumber: 2, query: new URLSearchParams(), consent: "all" })).toEqual({ allowed: true, returnPath: "/page/2" });
  });
});
