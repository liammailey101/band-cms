import { pageWireframesFor } from "../wireframes/wireframes";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenWorkspace } from "../../tests/fixtures";
import { loadPublishedPage } from "../sites/load-page";
import { loadSiteTheme } from "../themes/themes";
import { WIREFRAME_TOKENS } from "../themes/tokens";
import { resolveSiteByHost } from "../sites/resolve-site";
import {
  createArtist,
  createSite,
  findArtist,
  listArtistsWithSites,
  removeArtist,
  renameArtist,
} from "./artists";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { WorkspaceError, workspaceErrorMessage } from "./workspace-error";

const db = useTestDb({ beforeEach, afterAll });

async function twoWorkspaces() {
  const mine = await givenWorkspace(db, { slug: "midnight-mango" });
  const theirs = await givenWorkspace(db, { slug: "other-mgmt" });
  return { mine, theirs };
}

describe("Artists", () => {
  it("are created in a Workspace and listed by name", async () => {
    const { mine } = await twoWorkspaces();

    await createArtist(db, mine.id, { name: "The Undertones" });
    await createArtist(db, mine.id, { name: "  Ash  " });

    const listed = (await listArtistsWithSites(db, mine.id)).items;
    expect(listed.map((a) => a.name)).toEqual(["Ash", "The Undertones"]);
    expect(listed[0].sites).toEqual([]);
  });

  it("need a name", async () => {
    const { mine } = await twoWorkspaces();

    await expect(createArtist(db, mine.id, { name: "   " })).rejects.toThrow(WorkspaceError);
    expect((await listArtistsWithSites(db, mine.id)).items).toEqual([]);
  });

  it("can be renamed", async () => {
    const { mine } = await twoWorkspaces();
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });

    await renameArtist(db, mine.id, artist.id, { name: "Undertones" });

    expect((await findArtist(db, mine.id, artist.id))?.name).toBe("Undertones");
  });

  it("can be removed, taking their Sites offline", async () => {
    const { mine } = await twoWorkspaces();
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });
    await createSite(db, mine.id, artist.id, { name: "Main", subdomain: "undertones" });

    await removeArtist(db, mine.id, artist.id);

    expect((await listArtistsWithSites(db, mine.id)).items).toEqual([]);
    expect(await resolveSiteByHost(db, "undertones.bandcms.test", "bandcms.test")).toBeNull();
  });
});

describe("Sites", () => {
  it("can be several per Artist, each at its own free address", async () => {
    const { mine } = await twoWorkspaces();
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });

    await createSite(db, mine.id, artist.id, { name: "Main site", subdomain: "undertones" });
    await createSite(db, mine.id, artist.id, { name: "Tour 2027", subdomain: "Undertones-Tour" });

    const [listed] = (await listArtistsWithSites(db, mine.id)).items;
    expect(listed.sites.map((s) => [s.name, s.subdomain])).toEqual([
      ["Main site", "undertones"],
      ["Tour 2027", "undertones-tour"],
    ]);
  });

  it("serve an empty home Page at their address straight away", async () => {
    const { mine } = await twoWorkspaces();
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });

    await createSite(db, mine.id, artist.id, { name: "Main site", subdomain: "undertones" });

    const site = await resolveSiteByHost(db, "undertones.bandcms.test", "bandcms.test");
    expect(site).not.toBeNull();
    expect(await loadPublishedPage(db, site!.id, "/")).toMatchObject({ title: "Main site", components: [] });
  });

  it("can be built from wireframes, as a Site added from the Artist screen is, with a Page not found", async () => {
    const { mine } = await twoWorkspaces();
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });

    await createSite(db, mine.id, artist.id, { name: "Main site", subdomain: "undertones" }, { wireframes: DEFAULT_WIREFRAMES });

    const site = await resolveSiteByHost(db, "undertones.bandcms.test", "bandcms.test");
    expect(site).not.toBeNull();
    const home = await loadPublishedPage(db, site!.id, "/");
    expect(home?.title).toBe("Main site");
    expect(home?.components.map((c) => c.type)).toEqual(pageWireframesFor("home")[0].components.map((c) => c.type));
    expect(await loadPublishedPage(db, site!.id, "/not-found")).not.toBeNull();
  });

  it("start as a plain greyscale wireframe until a look is designed (ADR 0014)", async () => {
    const { mine } = await twoWorkspaces();
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });

    const site = await createSite(db, mine.id, artist.id, { name: "Main site", subdomain: "undertones" });

    expect(await loadSiteTheme(db, site.id)).toEqual({ tokens: WIREFRAME_TOKENS, customCss: "" });
  });

  it("cannot take an address another Site already has, in any Workspace", async () => {
    const { mine, theirs } = await twoWorkspaces();
    const theirArtist = await createArtist(db, theirs.id, { name: "Someone" });
    await createSite(db, theirs.id, theirArtist.id, { name: "Theirs", subdomain: "taken" });
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });

    await expect(
      createSite(db, mine.id, artist.id, { name: "Mine", subdomain: "TAKEN" }),
    ).rejects.toMatchObject({ code: "address-taken" });
  });

  it("refuses every problem with a new Site at once, naming each field", async () => {
    const { mine } = await twoWorkspaces();
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });
    await expect(createSite(db, mine.id, artist.id, { name: " ", subdomain: "under_tones" })).rejects.toMatchObject({
      problems: [
        { field: "name", code: "name-missing" },
        { field: "subdomain", code: "address-invalid" },
      ],
    });
  });

  it("refuses the platform's own labels as reserved", async () => {
    const { mine } = await twoWorkspaces();
    const artist = await createArtist(db, mine.id, { name: "The Undertones" });

    await expect(
      createSite(db, mine.id, artist.id, { name: "Main", subdomain: "Admin" }),
    ).rejects.toMatchObject({ code: "address-reserved" });
  });

  it.each(["", "-undertones", "undertones-", "under_tones", "under.tones", "a".repeat(64), "admin", "www", "preview"])(
    "refuses the address %j",
    async (subdomain) => {
      const { mine } = await twoWorkspaces();
      const artist = await createArtist(db, mine.id, { name: "The Undertones" });

      await expect(
        createSite(db, mine.id, artist.id, { name: "Main", subdomain }),
      ).rejects.toThrow(WorkspaceError);
    },
  );
});

describe("workspaceErrorMessage", () => {
  it("gives the message for one of our codes and nothing for anything else", () => {
    expect(workspaceErrorMessage("address-taken")).toMatch(/already in use/);
    expect(workspaceErrorMessage("toString")).toBeNull();
    expect(workspaceErrorMessage("<script>")).toBeNull();
    expect(workspaceErrorMessage(undefined)).toBeNull();
  });
});

describe("Workspace isolation", () => {
  it("lists only the Workspace's own Artists and Sites", async () => {
    const { mine, theirs } = await twoWorkspaces();
    const theirArtist = await createArtist(db, theirs.id, { name: "Not mine" });
    await createSite(db, theirs.id, theirArtist.id, { name: "Theirs", subdomain: "theirs" });
    await createArtist(db, mine.id, { name: "Mine" });

    const listed = (await listArtistsWithSites(db, mine.id)).items;

    expect(listed.map((a) => a.name)).toEqual(["Mine"]);
    expect(await findArtist(db, mine.id, theirArtist.id)).toBeNull();
  });

  it("does not let one Workspace rename, remove or add Sites to another's Artist", async () => {
    const { mine, theirs } = await twoWorkspaces();
    const theirArtist = await createArtist(db, theirs.id, { name: "Not mine" });

    await expect(renameArtist(db, mine.id, theirArtist.id, { name: "Hijacked" })).rejects.toThrow(
      WorkspaceError,
    );
    await expect(removeArtist(db, mine.id, theirArtist.id)).rejects.toThrow(WorkspaceError);
    await expect(
      createSite(db, mine.id, theirArtist.id, { name: "Sneaky", subdomain: "sneaky" }),
    ).rejects.toThrow(WorkspaceError);

    const [still] = (await listArtistsWithSites(db, theirs.id)).items;
    expect(still).toMatchObject({ name: "Not mine", sites: [] });
  });

  it("treats a malformed Artist id as not found rather than crashing", async () => {
    const { mine } = await twoWorkspaces();

    expect(await findArtist(db, mine.id, "not-a-uuid")).toBeNull();
    await expect(removeArtist(db, mine.id, "not-a-uuid")).rejects.toThrow(WorkspaceError);
  });
});
