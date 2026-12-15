import { describe, expect, it } from "vitest";
import { platformNav } from "./platform-nav";

describe("platformNav", () => {
  it("shows Platform staff to Platform owners only", () => {
    expect(platformNav({ path: "/", role: "owner" }).map((i) => i.label)).toEqual(["Overview", "Workspaces", "Help requests", "AI spend", "Business numbers", "Platform log", "Platform staff"]);
    expect(platformNav({ path: "/", role: "support" }).map((i) => i.label)).toEqual(["Overview", "Workspaces", "Help requests", "Platform log"]);
  });

  it("marks the item the path is in", () => {
    expect(platformNav({ path: "/staff", role: "owner" }).filter((i) => i.current).map((i) => i.label)).toEqual(["Platform staff"]);
    expect(platformNav({ path: "/staff/abc", role: "owner" }).filter((i) => i.current).map((i) => i.label)).toEqual(["Platform staff"]);
    expect(platformNav({ path: "/", role: "owner" }).filter((i) => i.current).map((i) => i.label)).toEqual(["Overview"]);
    expect(platformNav({ path: "/staffing", role: "owner" }).filter((i) => i.current)).toEqual([]);
  });
});
