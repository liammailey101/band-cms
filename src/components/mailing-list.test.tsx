import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MailingListSignUp, mailingListComponent } from "./mailing-list";
import type { ComponentContext } from "./definition";

const props = { heading: "Join the mailing list", intro: "News first.", buttonLabel: "Sign up" };

describe("Mailing list sign-up Component", () => {
  it("shows nothing until a list is connected", () => {
    expect(renderToStaticMarkup(<MailingListSignUp {...props} data={{ connected: false, outcome: null, returnPath: "/" }} />)).toBe("");
  });

  it("is a labelled email form with a hidden box for bots, a privacy note, and the way back", () => {
    const html = renderToStaticMarkup(<MailingListSignUp {...props} data={{ connected: true, outcome: null, returnPath: "/news/page/2" }} />);
    expect(html).toContain('action="/_mailing-list"');
    expect(html).toMatch(/<label for="(c-mailing-list-[0-9a-f]{8})-email" class="c-mailing-list__label">Email address<\/label>/);
    expect(html).toContain('autoComplete="email"');
    expect(html.match(/<input[^>]*name="bc_leave_empty"[^>]*>/)?.[0]).toMatch(/tabindex="-1"/i);
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('name="returnPath" value="/news/page/2"');
    expect(html).toContain(">Sign up</button>");
  });

  it("says kindly how a sign-up went, marking a bad address on the box itself", () => {
    const refused = renderToStaticMarkup(<MailingListSignUp {...props} data={{ connected: true, outcome: "refused", returnPath: "/" }} />);
    expect(refused).toContain("c-mailing-list__notice c-mailing-list__notice--problem");
    expect(refused).toContain("the mailing list wouldn&#x27;t accept that address");
    const unavailable = renderToStaticMarkup(<MailingListSignUp {...props} data={{ connected: true, outcome: "unavailable", returnPath: "/" }} />);
    expect(unavailable).toContain("Please try again later.");
    const invalid = renderToStaticMarkup(<MailingListSignUp {...props} data={{ connected: true, outcome: "invalid", returnPath: "/" }} />);
    expect(invalid).toContain('aria-invalid="true"');
    expect(invalid).toMatch(/aria-describedby="c-mailing-list-[0-9a-f]{8}-error c-mailing-list-[0-9a-f]{8}-privacy"/);
  });

  it("comes back to the same page and filters, without an earlier outcome", async () => {
    const context = {
      db: { select: () => ({ from: () => ({ where: async () => [] }) }) },
      artistId: "a",
      basePath: "/gigs",
      pageNumber: 2,
      query: new URLSearchParams("year=1979&mailing=sent"),
    } as unknown as ComponentContext;
    expect(await mailingListComponent.load!(mailingListComponent.defaults, context)).toEqual({ connected: false, outcome: "sent", returnPath: "/gigs/page/2?year=1979" });
  });
});
