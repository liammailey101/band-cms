import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProblemScreen, workspaceOfPath } from "./problem-screen";

describe("the admin's problem screen (#253)", () => {
  it("shows the title, the way back to the Overview and Get help from the address that failed", () => {
    const html = renderToStaticMarkup(
      <ProblemScreen title="Page not found" slug="midnight-mango" path="/midnight-mango/no/such">
        <p>There is no screen at this address.</p>
      </ProblemScreen>,
    );
    expect(html).toMatch(/<h1[^>]*>Page not found<\/h1>/);
    expect(html).toMatch(/<a[^>]*href="\/midnight-mango"[^>]*>Go to the Overview<\/a>/);
    expect(html).toContain('href="/midnight-mango/help?from=%2Fmidnight-mango%2Fno%2Fsuch"');
    expect(html).not.toContain("reference");
    expect(html).not.toContain("<main");
  });

  it("gives an error's reference to quote, and stands on its own in a card outside the shell", () => {
    const html = renderToStaticMarkup(
      <ProblemScreen title="Something went wrong" slug={null} path="/x" reference="1234567890" inShell={false} action={<button type="button">Try again</button>}>
        <p>Sorry.</p>
      </ProblemScreen>,
    );
    expect(html).toContain('<main id="main"');
    expect(html).toContain(">1234567890</code>");
    expect(html).toContain(">Try again</button>");
    expect(html).not.toContain("Go to the Overview");
  });

  it("finds the Workspace in an admin address", () => {
    expect(workspaceOfPath("/midnight-mango/artists/abc")).toBe("midnight-mango");
    expect(workspaceOfPath("/")).toBeNull();
    expect(workspaceOfPath("/_next/x")).toBeNull();
  });
});
