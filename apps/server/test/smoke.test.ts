import { describe, expect, it } from "vitest";
import { PLATFORM_VERSION } from "@erp/shared";

describe("@erp/server smoke", () => {
  it("reads shared PLATFORM_VERSION", () => {
    expect(PLATFORM_VERSION).toBe("0.0.1");
  });
});
