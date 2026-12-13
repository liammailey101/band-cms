import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SocialPanel } from "../../social/posts";
import { SocialPostFields } from "./social-post-fields";

const creator = { username: "theundertones", nickname: "The Undertones", privacyLevels: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], commentDisabled: true, duetDisabled: false, stitchDisabled: false, maxVideoSeconds: 600 };

function panel(video: boolean): SocialPanel {
  return {
    accounts: [{ network: "tiktok", name: "@theundertones, The Undertones", ticked: false, blocked: null, limit: 2200 }],
    sites: [{ id: "s1", name: "Main" }],
    mainSiteId: "s1",
    hasImage: true,
    tiktok: { creator, video },
  };
}

describe("the TikTok choices on the Social post panel", () => {
  it("names the account, makes the poster choose who can see it, and allows nothing the account switched off", () => {
    const html = renderToStaticMarkup(<SocialPostFields panel={panel(false)} idPrefix="news" />);
    expect(html).toContain("Posts to TikTok as The Undertones (@theundertones)");
    expect(html).not.toMatch(/name="socialNetworks" value="tiktok" checked/);
    expect(html).toMatch(/<option[^>]*value="" disabled="" selected="">Choose who can see it<\/option>/);
    expect(html).toMatch(/<option[^>]*value="SELF_ONLY">Only me<\/option>/);
    expect(html).toMatch(/<input type="checkbox" id="news-tiktokComment" disabled=""[^>]*name="tiktokComment"/);
    expect(html).not.toContain("tiktokDuet");
    expect(html).toContain("Music Usage Confirmation");
    expect(html).toContain("labelled ‘Paid partnership’");
  });

  it("shows a refused choice's message at its field", () => {
    const html = renderToStaticMarkup(<SocialPostFields panel={panel(false)} idPrefix="post" tiktokErrors={{ tiktokPrivacy: "Choose who can see the TikTok post." }} />);
    expect(html).toContain('<p id="post-tiktokPrivacy-error" class="text-sm font-medium text-destructive">Choose who can see the TikTok post.</p>');
    expect(html).toMatch(/<select[^>]*aria-describedby="post-tiktokPrivacy-error" aria-invalid="true"/);
  });

  it("offers Duet and Stitch for a video", () => {
    const html = renderToStaticMarkup(<SocialPostFields panel={panel(true)} idPrefix="news" />);
    expect(html).toContain('name="tiktokDuet"');
    expect(html).toContain('name="tiktokStitch"');
  });
});
