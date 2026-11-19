import { describe, expect, it } from "vitest";

describe("vitest worker environment", () => {
  it("runs server tests under TZ=Pacific/Auckland", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("Pacific/Auckland");
  });
});
