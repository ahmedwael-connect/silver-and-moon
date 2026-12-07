import type { AppIconConfig } from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  computeCircularRingPositions,
  computeProximityScale,
  resolveAppIconConfig,
} from "@/features/shell/circular-launcher-helpers";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function flattenKeysWithPlaceholders(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [key, val] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof val === "string") {
      const matches = Array.from(val.matchAll(/\{\{(\w+)\}\}/g))
        .map((m) => m[1] ?? "")
        .sort();
      result.set(fullKey, matches);
    } else if (typeof val === "object" && val !== null && !Array.isArray(val)) {
      for (const [k, v] of flattenKeysWithPlaceholders(val as Record<string, unknown>, fullKey)) {
        result.set(k, v);
      }
    }
  }
  return result;
}

describe("M14 Circular App Launcher, App Icon Studio & Top Sub-Menu Navigation (V139–V142)", () => {
  it("V139: computeCircularRingPositions places items in expanding concentric rings (1, 6, 12, ...) with increasing containerRadius", () => {
    const empty = computeCircularRingPositions(0);
    expect(empty.positions).toHaveLength(0);

    const single = computeCircularRingPositions(1);
    expect(single.positions).toEqual([{ x: 0, y: 0, ring: 0 }]);

    const seven = computeCircularRingPositions(7);
    expect(seven.positions).toHaveLength(7);
    expect(seven.positions.filter((p) => p.ring === 0)).toHaveLength(1);
    expect(seven.positions.filter((p) => p.ring === 1)).toHaveLength(6);
    expect(seven.containerRadius).toBeGreaterThan(single.containerRadius);

    const twenty = computeCircularRingPositions(20);
    expect(twenty.positions).toHaveLength(20);
    expect(twenty.positions.filter((p) => p.ring === 0)).toHaveLength(1);
    expect(twenty.positions.filter((p) => p.ring === 1)).toHaveLength(6);
    expect(twenty.positions.filter((p) => p.ring === 2)).toHaveLength(12);
    expect(twenty.positions.filter((p) => p.ring === 3)).toHaveLength(1);
    expect(twenty.containerRadius).toBeGreaterThan(seven.containerRadius);
  });

  it("V140: computeProximityScale scales nearby/hovered nodes smoothly and returns 1.0 when reducedMotion is true", () => {
    const hoveredScale = computeProximityScale(120, { isActive: true, reducedMotion: false });
    const nearScale = computeProximityScale(20, { reducedMotion: false });
    const midScale = computeProximityScale(100, { reducedMotion: false });
    const farScale = computeProximityScale(300, { reducedMotion: false });

    expect(hoveredScale).toBeGreaterThan(1.1);
    expect(nearScale).toBeGreaterThan(midScale);
    expect(midScale).toBeGreaterThan(farScale);
    expect(farScale).toBeLessThanOrEqual(1.0);

    expect(computeProximityScale(0, { isActive: true, reducedMotion: true })).toBe(1.0);
    expect(computeProximityScale(25, { reducedMotion: true })).toBe(1.0);
    expect(computeProximityScale(400, { reducedMotion: true })).toBe(1.0);
  });

  it("V141: resolveAppIconConfig returns custom iconConfig or curated defaults for official apps", () => {
    const custom: AppIconConfig = {
      kind: "preset",
      icon: "Sparkles",
      color: "#fef08a",
      bgColor: "#1e293b",
    };
    expect(resolveAppIconConfig("sales", custom)).toEqual(custom);

    const salesDefault = resolveAppIconConfig("sales", null);
    expect(salesDefault.kind).toBe("preset");
    if (salesDefault.kind === "preset") {
      expect(salesDefault.icon).toBe("ShoppingBag");
    }

    const contactsDefault = resolveAppIconConfig("contacts");
    expect(contactsDefault.kind).toBe("preset");
    if (contactsDefault.kind === "preset") {
      expect(contactsDefault.icon).toBe("Users");
    }

    const fallbackA = resolveAppIconConfig("custom_crm");
    const fallbackB = resolveAppIconConfig("custom_crm");
    expect(fallbackA).toEqual(fallbackB);
    expect(fallbackA.kind).toBe("preset");
  });

  it("V142: en.json and ar.json maintain 100% key and placeholder parity after M14 additions", () => {
    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    expect(Array.from(enMap.keys()).sort()).toEqual(Array.from(arMap.keys()).sort());
    for (const [key, placeholders] of enMap) {
      expect(arMap.get(key), `Placeholder mismatch on key "${key}"`).toEqual(placeholders);
    }
    expect(enMap.has("launcher.regionLabel")).toBe(true);
    expect(enMap.has("shell.appLauncher")).toBe(true);
    expect(enMap.has("shell.appSubmenuLabel")).toBe(true);
    expect(enMap.has("builder.iconStudio.previewLabel")).toBe(true);
  });
});
