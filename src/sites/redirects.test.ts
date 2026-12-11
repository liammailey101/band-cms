import { describe, expect, it } from "vitest";
import { matchRedirects, parseRedirects } from "./redirects";

const matchRedirect = (rules: Parameters<typeof matchRedirects>[0], path: string) => matchRedirects(rules, path)[0] ?? null;

const rules = (text: string) => {
  const parsed = parseRedirects(text);
  if (!parsed.ok) throw new Error(`line ${parsed.line}: ${parsed.problem}`);
  return parsed.rules;
};

describe("Site redirects", () => {
  it("send an old address to a new one, a whole address or parts of it", () => {
    const list = rules(`
# Old Squarespace pages
/discography | /music
/gallery/{slug} | /photos/{slug}
/about/* | /
/Teenage_Kicks | /music/songs/teenage-kicks
/merch | https://the-undertones.tmstor.es
/old/* | /new/*`);
    expect(matchRedirect(list, "/discography")).toEqual({ to: "/music" });
    expect(matchRedirect(list, "/gallery/derry-1979")).toEqual({ to: "/photos/derry-1979" });
    expect(matchRedirect(list, "/gallery")).toBeNull();
    expect(matchRedirect(list, "/about/the-band/john")).toEqual({ to: "/" });
    expect(matchRedirect(list, "/about")).toBeNull();
    expect(matchRedirect(list, "/Teenage_Kicks")).toEqual({ to: "/music/songs/teenage-kicks" });
    expect(matchRedirect(list, "/teenage_kicks")).toBeNull();
    expect(matchRedirect(list, "/merch")).toEqual({ to: "https://the-undertones.tmstor.es/" });
    expect(matchRedirect(list, "/old/a/b")).toEqual({ to: "/new/a/b" });
    expect(matchRedirect(list, "/somewhere-else")).toBeNull();
  });

  it("send an address naming a Content item to that item's own address, trying later lines when no item has the name", () => {
    expect(matchRedirect(rules("/articles/{slug} | news"), "/articles/album-out-now")).toEqual({ item: { contentType: "news", slug: "album-out-now" } });
    expect(matchRedirects(rules("/{slug} | song\n/{page} | /"), "/teenage-kicks")).toEqual([{ item: { contentType: "song", slug: "teenage-kicks" } }, { to: "/" }]);
  });

  it("refuse a line that can't work, naming it", () => {
    expect(parseRedirects("/a | /b\n/news | ")).toMatchObject({ ok: false, line: 2 });
    expect(parseRedirects("news | /b")).toMatchObject({ ok: false, line: 1 });
    expect(parseRedirects("/a/{slug} | /b/{name}")).toMatchObject({ ok: false, line: 1 });
    expect(parseRedirects("/a | news")).toMatchObject({ ok: false, line: 1 });
    expect(parseRedirects("/a | javascript:alert(1)")).toMatchObject({ ok: false, line: 1 });
    expect(parseRedirects("/a | //evil.example")).toMatchObject({ ok: false, line: 1 });
    expect(parseRedirects("/a/*/b | /c")).toMatchObject({ ok: false, line: 1 });
    expect(parseRedirects("/a | /a")).toMatchObject({ ok: false, line: 1 });
  });

  it("never sends visitors to another website through a part of the old address", () => {
    const list = rules("/old/{a} | /{a}\n/gallery/{slug} | /photos/{slug}\n/rest/* | /*");
    // Sites receive parts already decoded: a backslash or slash in one must stay inside it.
    expect(matchRedirect(list, "/old/\\evil.example")).toEqual({ to: "/%5Cevil.example" });
    expect(matchRedirect(list, "/rest//evil.example")).toEqual({ to: "/evil.example" });
    expect(matchRedirect(list, "/gallery/café")).toEqual({ to: "/photos/caf%C3%A9" });
    expect(parseRedirects("/a | /\\evil.example")).toMatchObject({ ok: false, line: 1 });
  });

  it("reads an old address written percent-encoded as the address it names", () => {
    expect(matchRedirect(rules("/caf%C3%A9 | /cafe"), "/café")).toEqual({ to: "/cafe" });
  });

  it("refuses redirects that would go round in a loop", () => {
    expect(parseRedirects("/a | /b\n/b | /a")).toMatchObject({ ok: false, line: 2 });
    expect(parseRedirects("/a | /a/")).toMatchObject({ ok: false, line: 1 });
    expect(parseRedirects("/a/* | /a/b/*")).toMatchObject({ ok: false, line: 1 });
    // A line that goes to a Content item doesn't count: it only goes on when the item is there.
    expect(parseRedirects("/discography | /music\n/{slug} | song")).toMatchObject({ ok: true });
  });
});
