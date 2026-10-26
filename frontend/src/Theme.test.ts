import { describe, it, expect } from "vitest";
import { validPreference, resolveTheme } from "./Theme";
describe("theme preferences", () => {
  it("defaults missing and invalid preferences to system", () => {
    for (const value of [null, "", "invalid", {}, undefined])
      expect(validPreference(value)).toBe("system");
  });
  it("respects explicit choices independently of system appearance", () => {
    for (const system of [true, false]) {
      expect(resolveTheme("light", system)).toBe("light");
      expect(resolveTheme("dark", system)).toBe("dark");
    }
  });
  it("resolves system changes", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
});
