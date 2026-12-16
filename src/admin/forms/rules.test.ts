import { describe, expect, it } from "vitest";
import { CHECKS, counterOf, farFutureWarning, longBodyWarning, nearLimit } from "./rules";

const ok = (value: unknown) => ({ ok: true, value });
const problem = (code: string) => ({ ok: false, code });

describe("always-true rules", () => {
  it("trims titles and names and keeps them to 120 characters", () => {
    expect(CHECKS.title("  Teenage Kicks  ")).toEqual(ok("Teenage Kicks"));
    expect(CHECKS.title("x".repeat(120))).toEqual(ok("x".repeat(120)));
    expect(CHECKS.title("x".repeat(121))).toEqual(problem("title-too-long"));
    expect(CHECKS.title("   ")).toEqual(problem("title-missing"));
  });

  it("keeps summaries and search descriptions to 160, search titles to 60", () => {
    expect(CHECKS.summary("x".repeat(160))).toEqual(ok("x".repeat(160)));
    expect(CHECKS.summary("x".repeat(161))).toEqual(problem("summary-too-long"));
    expect(CHECKS.summary("")).toEqual(ok(""));
    expect(CHECKS.seoDescription("x".repeat(161))).toEqual(problem("seo-description-too-long"));
    expect(CHECKS.seoTitle("x".repeat(61))).toEqual(problem("seo-title-too-long"));
  });

  it("keeps alt text to 250 characters, and refuses alt text that says nothing", () => {
    expect(CHECKS.altText("  The band on stage at the Ulster Hall ")).toEqual(ok("The band on stage at the Ulster Hall"));
    expect(CHECKS.altText("")).toEqual(ok(""));
    expect(CHECKS.altText("x".repeat(250))).toEqual(ok("x".repeat(250)));
    expect(CHECKS.altText("x".repeat(251))).toEqual(problem("alt-text-too-long"));
    expect(CHECKS.altText("Screenshot of the tour announcement")).toEqual(ok("Screenshot of the tour announcement"));
    expect(CHECKS.altText("The sleeve, saved as sleeve.png")).toEqual(ok("The sleeve, saved as sleeve.png"));
    for (const unhelpful of ["image", "Photo", "a picture", "IMG_1234.JPG", "DSC01234", "photo.jpeg", "band-live-1979.webp", "Screenshot 2024-01-02 at 10.11.12"]) {
      expect(CHECKS.altText(unhelpful)).toEqual(problem("alt-text-unhelpful"));
    }
    expect(CHECKS.altText("Image of Feargal Sharkey singing")).toEqual(ok("Image of Feargal Sharkey singing"));
  });

  it("keeps captions to 300 characters and credits to 120", () => {
    expect(CHECKS.caption("x".repeat(300))).toEqual(ok("x".repeat(300)));
    expect(CHECKS.caption("x".repeat(301))).toEqual(problem("caption-too-long"));
    expect(CHECKS.credit("  Sam Lee ")).toEqual(ok("Sam Lee"));
    expect(CHECKS.credit("x".repeat(121))).toEqual(problem("credit-too-long"));
  });

  it("needs a note when sending back, of 2,000 characters or fewer", () => {
    expect(CHECKS.note("  Fix the date. ")).toEqual({ ok: true, value: "Fix the date." });
    expect(CHECKS.note("   ")).toEqual({ ok: false, code: "note-missing" });
    expect(CHECKS.note("x".repeat(2001))).toEqual({ ok: false, code: "note-too-long" });
  });

  it("takes full https links, adding https:// when it was left off", () => {
    expect(CHECKS.link("https://tickets.example/ulster")).toEqual(ok("https://tickets.example/ulster"));
    expect(CHECKS.link("tickets.example/ulster")).toEqual(ok("https://tickets.example/ulster"));
    expect(CHECKS.link("tickets.example:8443/ulster")).toEqual(ok("https://tickets.example:8443/ulster"));
    expect(CHECKS.link("")).toEqual(ok(null));
    for (const bad of ["http://tickets.example", "javascript:alert(1)", "mailto:a@b.test", "not a link", "https://"]) expect(CHECKS.link(bad)).toEqual(problem("link-invalid"));
  });

  it("takes an email, or a mailto link, where an email fits", () => {
    expect(CHECKS.linkOrEmail("mailto:news@theundertones.com")).toEqual(ok("mailto:news@theundertones.com"));
    expect(CHECKS.linkOrEmail("news@theundertones.com")).toEqual(ok("mailto:news@theundertones.com"));
    expect(CHECKS.linkOrEmail("theundertones.com")).toEqual(ok("https://theundertones.com"));
    expect(CHECKS.email(" Fan@Example.com ")).toEqual(ok("Fan@Example.com"));
    expect(CHECKS.email("fan@example")).toEqual(problem("email-invalid"));
  });

  it("takes only real dates", () => {
    expect(CHECKS.date("1979-12-10")).toEqual(ok("1979-12-10"));
    expect(CHECKS.date("2027-02-30")).toEqual(problem("date-invalid"));
    expect(CHECKS.date("")).toEqual(ok(null));
    expect(CHECKS.requiredDate("")).toEqual(problem("date-missing"));
    expect(CHECKS.requiredDate("2027-02-30")).toEqual(problem("date-invalid"));
  });

  it("takes URL names of a-z, 0-9 and hyphens", () => {
    expect(CHECKS.slug(" Teenage-Kicks ")).toEqual(ok("teenage-kicks"));
    expect(CHECKS.slug("")).toEqual(ok(""));
    for (const bad of ["Teenage Kicks", "teenage_kicks", "-kicks", "x".repeat(81)]) expect(CHECKS.slug(bad)).toEqual(problem("slug-invalid"));
  });
});

describe("warnings that do not stop a save", () => {
  it("asks about a date more than two years ahead", () => {
    const now = new Date("2026-12-12T10:00:00Z");
    expect(farFutureWarning("2028-12-11", now)).toBeNull();
    expect(farFutureWarning("2028-12-13", now)).toBe("This date is more than 2 years away. Are you sure?");
    expect(farFutureWarning("not a date", now)).toBeNull();
  });

  it("warns about body text past 10,000 words", () => {
    expect(longBodyWarning("word ".repeat(10_000))).toBeNull();
    expect(longBodyWarning("word ".repeat(10_001))).toBe("This is over 10,000 words. Long pages are hard to read: consider splitting it.");
  });

  it("turns a counter amber near the limit: summaries past 150 of 160", () => {
    expect(nearLimit("summary", 150)).toBe(false);
    expect(nearLimit("summary", 151)).toBe(true);
    expect(nearLimit("title", 110)).toBe(true);
    expect(nearLimit("title", 100)).toBe(false);
  });
});

describe("counters", () => {
  it("count down to the limit, then up past it", () => {
    expect(counterOf("summary", 10)).toEqual({ text: "You have 150 characters remaining", state: "ok", shown: true });
    expect(counterOf("summary", 159)).toEqual({ text: "You have 1 character remaining", state: "near", shown: true });
    expect(counterOf("summary", 162)).toEqual({ text: "You have 2 characters too many", state: "over", shown: true });
  });

  it("show only within 20% of the limit, except summaries and search descriptions", () => {
    expect(counterOf("title", 95).shown).toBe(false);
    expect(counterOf("title", 96).shown).toBe(true);
    expect(counterOf("title", 130).shown).toBe(true);
    expect(counterOf("seoDescription", 0).shown).toBe(true);
  });
});
