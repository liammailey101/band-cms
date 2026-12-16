import { describe, expect, it } from "vitest";
import type { ArtistAccess } from "../permissions";
import { adminNav, artistHref, pathItem, pathSubject, type NavArtist } from "./admin-nav";

const id = "11111111-1111-4111-8111-111111111111";
const siteId = "22222222-2222-4222-8222-222222222222";
const artist = (access: ArtistAccess, sites = [{ id: siteId, name: "Main" }]): NavArtist => ({ id, name: "The Undertones", access, sites, siteId: null });
const labels = (groups: ReturnType<typeof adminNav>) => groups.map((g) => [g.label, g.items.map((i) => i.label)]);
const current = (groups: ReturnType<typeof adminNav>) => groups.flatMap((g) => g.items).filter((i) => i.current).map((i) => i.label);

describe("the admin sidebar", () => {
  it("shows an owner everything, grouped as Site, Content, Artist, Fan club, Inbox, Connections and Workspace", () => {
    const groups = adminNav({ path: "/mm", slug: "mm", isOwner: true, approves: true, artist: artist({ role: "owner", approval: true }) });
    expect(labels(groups)).toEqual([
      [null, ["Overview"]],
      ["Site", ["Pages", "Look", "Design with AI", "Analytics", "Privacy and cookies", "Redirects"]],
      ["Content", ["News", "Gigs", "Releases", "Photo galleries", "Video galleries", "Songs"]],
      ["Artist", ["Profile", "Line-up", "Press quotes", "Media library"]],
      ["Fan club", ["Fans", "Fan stories", "Presale codes"]],
      ["Inbox", ["Enquiries"]],
      ["Connections", ["Social accounts", "Bandsintown", "Mailing list", "Import"]],
      ["Workspace", ["Approvals", "Staff and roles", "Analytics", "Billing", "Changes by Band CMS"]],
    ]);
    expect(current(groups)).toEqual(["Overview"]);
  });

  it("shows each role only what it may open", () => {
    const designer = adminNav({ path: "/mm", slug: "mm", isOwner: false, approves: false, artist: artist({ role: "designer", approval: true }) });
    expect(labels(designer)).toEqual([
      [null, ["Overview"]],
      ["Site", ["Pages", "Look", "Design with AI", "Analytics", "Privacy and cookies", "Redirects"]],
      ["Artist", ["Media library"]],
    ]);
    const contributor = adminNav({ path: "/mm", slug: "mm", isOwner: false, approves: false, artist: artist({ role: "contributor", approval: true }) });
    expect(labels(contributor)).toEqual([
      [null, ["Overview"]],
      ["Content", ["News", "Gigs", "Releases", "Photo galleries", "Video galleries", "Songs"]],
      ["Artist", ["Media library"]],
      ["Connections", ["Import"]],
    ]);
    const editor = adminNav({ path: "/mm", slug: "mm", isOwner: false, approves: true, artist: artist({ role: "editor", approval: true }) });
    expect(labels(editor).at(-4)).toEqual(["Fan club", ["Fans", "Fan stories", "Presale codes"]]);
    expect(labels(editor).at(-3)).toEqual(["Inbox", ["Enquiries"]]);
    expect(labels(editor).at(-2)).toEqual(["Connections", ["Social accounts", "Bandsintown", "Mailing list", "Import"]]);
    expect(labels(editor)[1]).toEqual(["Site", ["Analytics"]]);
  });

  it("marks the section a screen belongs to: an item under Gigs, the Theme over Pages, a Page's builder under Pages", () => {
    const owner = (path: string) => current(adminNav({ path, slug: "mm", isOwner: true, approves: true, artist: artist({ role: "owner", approval: true }) }));
    expect(owner(`/mm/artists/${id}/gigs/${siteId}`)).toEqual(["Gigs"]);
    expect(owner(`/mm/sites/${siteId}/look`)).toEqual(["Look"]);
    expect(owner(`/mm/pages/${siteId}`)).toEqual(["Pages"]);
    expect(owner(`/mm/sites/${siteId}/design/${id}`)).toEqual(["Design with AI"]);
    expect(owner(`/mm/artists/${id}`)).toEqual([]);
  });

  it("leaves out the Site group for an Artist with no Site", () => {
    const groups = adminNav({ path: "/mm", slug: "mm", isOwner: true, approves: false, artist: artist({ role: "owner", approval: true }, []) });
    expect(labels(groups)[1][0]).toBe("Content");
  });
});

describe("admin paths", () => {
  it("name the Artist, Site or Page a screen is about", () => {
    expect(pathSubject(`/mm/artists/${id}/gigs`, "mm")).toEqual({ kind: "artist", id });
    expect(pathSubject(`/mm/sites/${siteId}`, "mm")).toEqual({ kind: "site", id: siteId });
    expect(pathSubject(`/mm/pages/${siteId}`, "mm")).toEqual({ kind: "page", id: siteId });
    expect(pathSubject("/mm/staff", "mm")).toBeNull();
    expect(pathSubject(`/other/artists/${id}`, "mm")).toBeNull();
  });

  it("name the one Page or Content item a screen is about", () => {
    expect(pathItem(`/mm/pages/${siteId}/x`, "mm")).toEqual({ kind: "page", id: siteId, href: `/mm/pages/${siteId}` });
    expect(pathItem(`/mm/artists/${id}/gigs/${siteId}`, "mm")).toEqual({ kind: "gig", id: siteId, href: `/mm/artists/${id}/gigs/${siteId}` });
    expect(pathItem(`/mm/artists/${id}/photo-galleries/${siteId}`, "mm")?.kind).toBe("photo-gallery");
    expect(pathItem(`/mm/artists/${id}/lineup/${siteId}`, "mm")).toBeNull();
    expect(pathItem(`/mm/artists/${id}/gigs`, "mm")).toBeNull();
  });

  it("send the Artist switcher to the first screen each role opens", () => {
    expect(artistHref("mm", { id, access: { role: "owner", approval: true } })).toBe(`/mm/artists/${id}`);
    expect(artistHref("mm", { id, access: { role: "editor", approval: true } })).toBe(`/mm/artists/${id}/news`);
    expect(artistHref("mm", { id, access: { role: "designer", approval: true } })).toBe(`/mm/artists/${id}/media`);
  });
});
