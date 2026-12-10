import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readZip, streamBytes } from "../../tests/zip";
import { zipStream, type ZipEntry } from "./zip";

async function* from(entries: ZipEntry[]) {
  yield* entries;
}

describe("zipStream", () => {
  it("writes an archive any ZIP reader opens, with UTF-8 names and exact bytes", async () => {
    const photo = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0, 255]);
    const bytes = await streamBytes(zipStream(from([{ name: "README.txt", bytes: Buffer.from("hello") }, { name: "media/Café ☕.jpg", bytes: photo }])));
    const files = readZip(bytes);
    expect(files.get("README.txt")!.toString()).toBe("hello");
    expect(new Uint8Array(files.get("media/Café ☕.jpg")!)).toEqual(photo);

    const file = path.join(await mkdtemp(path.join(tmpdir(), "bandcms-zip-")), "a.zip");
    await writeFile(file, bytes);
    const check = execFileSync("python3", ["-I", "-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), z.namelist())", file]).toString();
    expect(check).toContain("None ['README.txt', 'media/Café ☕.jpg']");
  });

  it("adds ZIP64 end records past 65,535 entries", async () => {
    const many = Array.from({ length: 70_000 }, (_, i) => ({ name: `f${i}`, bytes: Buffer.from([i % 256]) }));
    const file = path.join(await mkdtemp(path.join(tmpdir(), "bandcms-zip-")), "many.zip");
    await writeFile(file, await streamBytes(zipStream(from(many))));
    const check = execFileSync("python3", ["-I", "-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.namelist()), z.read('f69999'))", file]).toString();
    // 69,999 % 256 is 111, an "o".
    expect(check.trim()).toBe("None 70000 b'o'");
  });

  it("ends the source when the download is cancelled", async () => {
    let ended = false;
    async function* source() {
      try {
        for (let i = 0; ; i++) yield { name: `f${i}`, bytes: Buffer.alloc(10) };
      } finally {
        ended = true;
      }
    }
    const reader = zipStream(source()).getReader();
    await reader.read();
    await reader.cancel();
    expect(ended).toBe(true);
  });
});
