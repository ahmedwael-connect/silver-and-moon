import { describe, expect, it } from "vitest";
import { PLATFORM_VERSION } from "../src/index.js";

describe("@erp/shared smoke", () => {
  it("exports PLATFORM_VERSION", () => {
    expect(PLATFORM_VERSION).toBe("1.5.0");
  });
});
