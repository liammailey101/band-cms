import { describe, expect, it } from "vitest";
import { isUniqueViolation } from "./errors";

describe("isUniqueViolation", () => {
  const driverError = Object.assign(new Error("duplicate key"), { code: "23505", constraint: "pages_site_path_unique" });

  it("recognises a unique index violation, also when wrapped by Drizzle", () => {
    expect(isUniqueViolation(driverError)).toBe(true);
    expect(isUniqueViolation(new Error("Failed query", { cause: driverError }), "pages_site_path_unique")).toBe(true);
  });

  it("ignores other errors and other indexes", () => {
    expect(isUniqueViolation(driverError, "staff_workspace_email_unique")).toBe(false);
    expect(isUniqueViolation(Object.assign(new Error("deadlock"), { code: "40P01" }))).toBe(false);
    expect(isUniqueViolation("not an error")).toBe(false);
  });
});
