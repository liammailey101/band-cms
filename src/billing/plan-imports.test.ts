import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(import.meta.dirname, "..");
const planFile = path.join(src, "billing", "plan.ts");

/** The files a module loads when it runs: its value imports and re-exports, not `import type`. */
function runtimeImports(file: string): string[] {
  const code = readFileSync(file, "utf8");
  const found: string[] = [];
  const statement = /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm;
  for (const [, spec] of code.matchAll(statement)) {
    const base = spec.startsWith("@/") ? path.join(src, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(file), spec) : null;
    if (!base) continue;
    const resolved = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((p) => existsSync(p) && p.match(/\.tsx?$/));
    if (resolved) found.push(resolved);
  }
  return found;
}

/** A chain of runtime imports from `from` back to `target`, or null if there is none. */
function pathTo(target: string, from: string): string[] | null {
  const seen = new Set<string>();
  const walk = (file: string, chain: string[]): string[] | null => {
    for (const next of runtimeImports(file)) {
      if (next === target) return [...chain, next];
      if (seen.has(next)) continue;
      seen.add(next);
      const found = walk(next, [...chain, next]);
      if (found) return found;
    }
    return null;
  };
  return walk(from, [from]);
}

describe("src/billing/plan.ts imports", () => {
  // plan.ts lists every Plus feature, and the features load the Page builder and the Component
  // registry. A module on that path that loads plan.ts again makes an import cycle: whichever
  // module a server loads first decides whether PLUS_FEATURES meets a feature not yet defined
  // (#251). Such modules import the Plus check from ./plus-check instead.
  it("is never loaded again by anything it loads", () => {
    const cycle = pathTo(planFile, planFile);
    expect(cycle?.map((p) => path.relative(src, p)).join(" -> ") ?? null).toBeNull();
  });
});
