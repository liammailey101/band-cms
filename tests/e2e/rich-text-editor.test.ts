import AxeBuilder from "@axe-core/playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminOrigin, inBrowser } from "./browser";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The rich text editor (#126): existing text opens and saves unchanged; the toolbar works by keyboard. */
const run = Date.now().toString(36);
let cookie = "";
let artistPath = "";

beforeAll(async () => {
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Editor ${run}` }, cookie })).headers.location as string;
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
});

async function songWithNotes(notes: string) {
  const created = await send(adminHost, `${artistPath}/songs/create`, { form: { title: `Song ${run}` }, cookie });
  const song = (created.headers.location as string).split("?")[0];
  await send(adminHost, `${song}/save`, { form: { title: `Song ${run}`, writers: "", notes, lyrics: "", slug: "" }, cookie });
  return song;
}

describe("the rich text editor", () => {
  it("opens existing text in the editor and saves it unchanged", async () => {
    const notes = "# Old main heading\n\nSee [the dates](/tour) and [email us](mailto:news@example.com).\nA second line.\n\n### Smaller";
    const song = await songWithNotes(notes);
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${song}`);
      const editor = page.getByRole("textbox", { name: "Notes" });
      await editor.waitFor();
      expect(await editor.locator("h1").textContent()).toBe("Old main heading");
      expect(await editor.locator('a[href="/tour"]').textContent()).toBe("the dates");
      expect(await page.locator('input[type="hidden"][name="notes"]').inputValue()).toBe(notes);
      await page.getByRole("button", { name: "Save draft" }).click();
      await page.waitForURL(/saved/);
      await page.getByRole("textbox", { name: "Notes" }).waitFor();
      expect(await page.locator('input[type="hidden"][name="notes"]').inputValue()).toBe(notes);
    });
  });

  it("makes headings, links, lists, bold and quotes by keyboard, and passes axe", async () => {
    const song = await songWithNotes("");
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${song}`);
      const editor = page.getByRole("textbox", { name: "Notes" });
      await editor.click();
      await page.keyboard.type("Tour news");
      // Shift+Tab from the text reaches the toolbar, one stop; arrows move along it.
      await page.keyboard.press("Shift+Tab");
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Bold");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Heading");
      await page.keyboard.press("Enter");
      expect(await page.getByRole("button", { name: "Heading", exact: true }).getAttribute("aria-pressed")).toBe("true");
      await editor.press("End");
      await editor.press("Enter");
      await page.keyboard.type("Get tickets");
      await page.keyboard.press("Shift+Home");
      await page.keyboard.press("Control+k");
      const address = page.getByRole("textbox", { name: "Link address" });
      await address.fill("javascript:alert(1)");
      await address.press("Enter");
      await page.getByText("Enter a web address such as https://example.com").waitFor();
      await address.fill("tickets.example.com");
      await address.press("Enter");
      await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("song-notes");
      expect(await page.locator('input[type="hidden"][name="notes"]').inputValue()).toBe("## Tour news\n\n[Get tickets](https://tickets.example.com)");
      // Shortcuts: a bulleted list with a bold word, and a quote.
      await editor.press("End");
      await editor.press("Enter");
      await page.keyboard.press("Control+Shift+8");
      await page.keyboard.type("Derry ");
      await page.keyboard.press("Control+b");
      await page.keyboard.type("Guildhall");
      await page.keyboard.press("Control+b");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Control+Shift+b");
      await page.keyboard.type("Brilliant night");
      expect(await page.getByRole("button", { name: "Quote" }).getAttribute("aria-pressed")).toBe("true");
      expect(await page.locator('input[type="hidden"][name="notes"]').inputValue()).toBe(
        "## Tour news\n\n[Get tickets](https://tickets.example.com)\n\n- Derry **Guildhall**\n\n> Brilliant night",
      );
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  });

  it("keeps headings, lists, bold and links from pasted text and drops fonts, sizes and colours", async () => {
    const song = await songWithNotes("");
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${song}`);
      const editor = page.getByRole("textbox", { name: "Notes" });
      await editor.click();
      await page.evaluate(() => {
        const data = new DataTransfer();
        data.setData(
          "text/html",
          '<h2 style="color:red;font-family:Comic Sans">News</h2><p><b>Bold</b> and <span style="font-size:40px">big</span> <a href="https://example.com/x">link</a></p><ul><li>One</li><li>Two</li></ul>',
        );
        document.activeElement?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      });
      await expect.poll(() => page.locator('input[type="hidden"][name="notes"]').inputValue()).toBe("## News\n\n**Bold** and big [link](https://example.com/x)\n\n- One\n- Two");
    });
  });
});
