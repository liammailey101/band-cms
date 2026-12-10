import { describe, expect, it } from "vitest";
import { checkCustomCss, CUSTOM_CSS_MAX_LENGTH } from "./custom-css";

describe("customer CSS check", () => {
  it("accepts ordinary CSS, media queries and font faces", () => {
    const css = `.c-rich-text h1 { letter-spacing: 0.05em; }
@media (min-width: 60em) { .c-rich-text { max-width: 80ch; } }
@font-face { font-family: "Band"; src: url("https://cdn.example/band.woff2"); }`;

    expect(checkCustomCss(css)).toEqual({ ok: true, css });
    expect(checkCustomCss("   ")).toEqual({ ok: true, css: "" });
  });

  it("refuses CSS it cannot read, saying near which line", () => {
    expect(checkCustomCss(".a { color: red; }\n.b { color: blue;\n")).toMatchObject({ ok: false, reason: "syntax", line: 2 });
    expect(checkCustomCss(".a { color: red; } }")).toMatchObject({ ok: false, reason: "syntax", line: 1 });
    expect(checkCustomCss("/* never closed")).toMatchObject({ ok: false, reason: "syntax" });
    expect(checkCustomCss('.a::after { content: "x }')).toMatchObject({ ok: false, reason: "syntax" });
  });

  it("refuses anything that could escape the page's style element or run script", () => {
    expect(checkCustomCss("</style><script>alert(1)</script>")).toMatchObject({ ok: false, reason: "html", line: 1 });
    expect(checkCustomCss('.a { content: "<!--"; }')).toMatchObject({ ok: false, reason: "html" });
    expect(checkCustomCss(".a { background: url(javascript:alert(1)); }")).toMatchObject({ ok: false, reason: "script" });
  });

  it("refuses @import, which would load other stylesheets outside the layer", () => {
    expect(checkCustomCss('\n@import url("https://evil.example/x.css");')).toMatchObject({ ok: false, reason: "import", line: 2 });
  });

  it("refuses CSS over the size limit", () => {
    expect(checkCustomCss("a{}".padEnd(CUSTOM_CSS_MAX_LENGTH + 1, " "))).toMatchObject({ ok: false, reason: "too-long" });
  });
});
