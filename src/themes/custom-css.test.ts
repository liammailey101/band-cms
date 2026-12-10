import { describe, expect, it } from "vitest";
import { checkCustomCss, CUSTOM_CSS_MAX_LENGTH } from "./custom-css";

describe("custom CSS check", () => {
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
    expect(checkCustomCss(".a { background: url(javascript:alert(1)); }")).toMatchObject({ ok: false });
    expect(checkCustomCss(".a { background: url(\"javascript:x\"); }")).toMatchObject({ ok: false, reason: "url" });
    expect(checkCustomCss(".a { width: expression(alert(1)); }")).toMatchObject({ ok: false, reason: "script" });
  });

  it("refuses strings broken across lines, which browsers and parsers end in different places", () => {
    // A browser ends the string at the newline, so the braces after it would close the layer.
    const escape = 'a{content:"\n}}body{display:none}x{y:"}';
    expect(checkCustomCss(escape)).toMatchObject({ ok: false, reason: "syntax", line: 1 });
    expect(checkCustomCss("a{content:'x\\\ny'}")).toEqual({ ok: true, css: "a{content:'x\\\ny'}" });
  });

  it("reads braces as a browser does: inside strings, comments, url() and escapes they don't count", () => {
    expect(checkCustomCss('a { content: "}"; } /* } */ b { background: url(x}y.png); } c\\} { color: red; }')).toMatchObject({ ok: true });
    expect(checkCustomCss("a { b: url(x.png; }")).toMatchObject({ ok: false, reason: "syntax" });
    expect(checkCustomCss("a { b: (c; }")).toMatchObject({ ok: false, reason: "syntax" });
  });

  it("allows url() only to https addresses, data, or paths on the Site itself", () => {
    expect(checkCustomCss('a { background: url("https://cdn.example/x.png"); }')).toMatchObject({ ok: true });
    expect(checkCustomCss("a { background: url(/media/x.png); }")).toMatchObject({ ok: true });
    expect(checkCustomCss("a { background: url(data:image/png;base64,AAAA); }")).toMatchObject({ ok: true });
    expect(checkCustomCss("a { background: url(http://insecure.example/x.png); }")).toMatchObject({ ok: false, reason: "url" });
    expect(checkCustomCss("a { background: url(ftp://x/y); }")).toMatchObject({ ok: false, reason: "url" });
  });

  it("sees through CSS escapes when looking for script", () => {
    expect(checkCustomCss("a { background: url(java\\73 cript:alert(1)); }")).toMatchObject({ ok: false });
  });

  it("refuses @import, which would load other stylesheets outside the layer", () => {
    expect(checkCustomCss('\n@import url("https://evil.example/x.css");')).toMatchObject({ ok: false, reason: "import", line: 2 });
  });

  it("refuses CSS over the size limit", () => {
    expect(checkCustomCss("a{}".padEnd(CUSTOM_CSS_MAX_LENGTH + 1, " "))).toMatchObject({ ok: false, reason: "too-long" });
  });
});
