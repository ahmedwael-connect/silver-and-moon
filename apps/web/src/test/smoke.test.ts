import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

describe("web tooling smoke", () => {
  it("merges Tailwind class names cleanly", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });
});
