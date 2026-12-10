import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createArtist, createSite, removeArtist, renameArtist } from "../admin/artists";
import { endSession, redeemSignInLink, requestSignInLink } from "../admin/sign-in";
import { inviteStaff, removeStaff, setStaffRoles } from "../admin/staff";
import type { AdminEmail, Mailer } from "../email/mailer";
import { runWithLogContext, setLogSink } from "./log";

/** Key domain events are logged with their ids, so a later error can be traced back to what happened. */
const db = useTestDb({ beforeEach, afterAll });
let lines: Record<string, unknown>[] = [];

beforeEach(() => {
  lines = [];
  setLogSink((l) => lines.push(JSON.parse(l)));
});
afterEach(() => setLogSink(null));

const events = () => lines.map((l) => l.event);
const adminOrigin = "https://admin.bandcms.test";

describe("domain events", () => {
  it("logs Artist and Site changes with their ids and the Workspace", async () => {
    const workspace = await givenWorkspace(db);

    const artist = await createArtist(db, workspace.id, { name: "The Undertones" });
    await renameArtist(db, workspace.id, artist.id, { name: "Undertones" });
    const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
    await removeArtist(db, workspace.id, artist.id);

    expect(events()).toEqual(["artist.created", "artist.renamed", "site.created", "artist.removed"]);
    expect(lines[2]).toMatchObject({ workspaceId: workspace.id, artistId: artist.id, siteId: site.id });
  });

  it("logs Staff invitations, role changes and removals without email addresses", async () => {
    const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
    const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
    const sent: AdminEmail[] = [];
    const mailer: Mailer = { send: async (e) => void sent.push(e) };

    await inviteStaff(db, mailer, {
      workspace,
      invitedBy: owner,
      email: "dee@example.com",
      name: "Dee",
      roles: { [artist.id]: "editor" },
      adminOrigin,
    });
    const staffId = lines[0].staffId as string;
    await setStaffRoles(db, workspace.id, staffId, { [artist.id]: "designer" });
    await removeStaff(db, workspace.id, staffId);

    expect(events()).toEqual(["staff.invited", "staff.roles_changed", "staff.removed"]);
    expect(lines[1]).toMatchObject({ workspaceId: workspace.id, staffId, roles: { [artist.id]: "designer" } });
    expect(JSON.stringify(lines)).not.toContain("dee@example.com");
  });

  it("logs sign-in steps without tokens or email addresses", async () => {
    const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
    const person = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
    const sent: AdminEmail[] = [];
    const mailer: Mailer = { send: async (e) => void sent.push(e) };

    await requestSignInLink(db, mailer, { workspaceSlug: "midnight-mango", email: "nobody@x.test", adminOrigin });
    await requestSignInLink(db, mailer, { workspaceSlug: "midnight-mango", email: "owner@x.test", adminOrigin });
    const token = new URL(sent[0].link).searchParams.get("token")!;
    const session = await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token });
    await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token });
    await endSession(db, session!.sessionToken);

    expect(lines.map((l) => [l.event, l.matched ?? l.reason ?? null])).toEqual([
      ["auth.sign_in_link.requested", false],
      ["auth.sign_in_link.requested", true],
      ["auth.signed_in", null],
      ["auth.sign_in.failed", "link-used-or-expired"],
      ["auth.signed_out", null],
    ]);
    expect(lines[2]).toMatchObject({ staffId: person.id });
    const text = JSON.stringify(lines);
    expect(text).not.toContain(token);
    expect(text).not.toContain(session!.sessionToken);
    expect(text).not.toContain("owner@x.test");
  });

  it("carries the request's context onto domain events", async () => {
    const workspace = await givenWorkspace(db);

    await runWithLogContext({ requestId: "req-7", staffId: "s-1" }, () =>
      createArtist(db, workspace.id, { name: "Ash" }),
    );

    expect(lines[0]).toMatchObject({ event: "artist.created", requestId: "req-7", staffId: "s-1" });
  });
});
