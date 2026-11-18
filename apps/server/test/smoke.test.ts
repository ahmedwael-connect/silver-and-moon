import { describe, expect, it } from "vitest";
import { getVersion } from "../src/index.js";

describe("@erp/server smoke", () => {
  it("returns the platform version", () => {
    expect(getVersion()).toBe("0.0.1");
  });
});
