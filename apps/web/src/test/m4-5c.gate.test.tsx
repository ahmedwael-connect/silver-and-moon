import { afterEach, describe, expect, it } from "vitest";
import { formatCalendarDate, formatDateTime } from "../features/records/format";
import { formatAdminTimestamp } from "../features/settings/format-timestamp";
import ar from "../lib/i18n/ar.json";
import en from "../lib/i18n/en.json";
import {
  applyDocumentDirection,
  getStoredLanguage,
  LANGUAGE_STORAGE_KEY,
  resolveInitialLanguage,
  setStoredLanguage,
} from "../lib/i18n/index";

function flattenLeaves(obj: Record<string, unknown>, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out.set(full, value);
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      for (const [k, v] of flattenLeaves(value as Record<string, unknown>, full)) {
        out.set(k, v);
      }
    }
  }
  return out;
}

function extractPlaceholders(text: string): string[] {
  const matches = text.match(/\{\{[a-zA-Z0-9_]+\}\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe("M4.5c Arabic & RTL Unit Gate (V42–V46)", () => {
  afterEach(() => {
    window.localStorage.clear();
    applyDocumentDirection("en");
  });

  it("V42: ar.json has 100% leaf-key parity, non-empty strings, and exact {{placeholder}} parity with en.json", () => {
    const enLeaves = flattenLeaves(en);
    const arLeaves = flattenLeaves(ar);

    const missingInAr = [...enLeaves.keys()].filter((k) => !arLeaves.has(k));
    const extraInAr = [...arLeaves.keys()].filter((k) => !enLeaves.has(k));
    expect(missingInAr, "keys missing in ar.json").toEqual([]);
    expect(extraInAr, "extra keys in ar.json").toEqual([]);

    for (const [key, enVal] of enLeaves) {
      const arVal = arLeaves.get(key) ?? "";
      expect(arVal.trim().length, `empty Arabic value for ${key}`).toBeGreaterThan(0);
      expect(extractPlaceholders(arVal), `placeholder mismatch for ${key}`).toEqual(
        extractPlaceholders(enVal),
      );
    }

    expect(ar.brand.name).toBe("Silver & Moon");
  });

  it("V43: erp:lang storage codec defaults to en, round-trips ar, and ignores invalid values", () => {
    expect(resolveInitialLanguage()).toBe("en");
    setStoredLanguage("ar");
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("ar");
    expect(getStoredLanguage()).toBe("ar");
    expect(resolveInitialLanguage()).toBe("ar");

    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "fr");
    expect(getStoredLanguage()).toBeNull();
    expect(resolveInitialLanguage()).toBe("en");
  });

  it("V44: applyDocumentDirection sets dir=rtl for ar and restores dir=ltr for en", () => {
    applyDocumentDirection("ar");
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");

    applyDocumentDirection("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.documentElement.dir).toBe("ltr");
  });

  it("V45: formatCalendarDate and formatDateTime format ar-EG-u-nu-latn (Arabic words + Western 0-9) under Pacific/Auckland", () => {
    const arDate = formatCalendarDate("2026-11-26", "ar");
    expect(arDate).toContain("2026");
    expect(arDate).toContain("26");
    expect(arDate).not.toMatch(/[٠-٩]/);

    const enDate = formatCalendarDate("2026-11-26", "en");
    expect(enDate).toBe("Nov 26, 2026");

    const arDt = formatDateTime("2026-11-26T10:30:00.000Z", "Pacific/Auckland", "ar");
    expect(arDt.utcTooltip).toBe("2026-11-26T10:30:00.000Z");
    expect(arDt.localText).not.toMatch(/[٠-٩]/);
    expect(arDt.localText).toMatch(/\d/);
  });

  it("V46: formatAdminTimestamp formats relative and exact timestamps in ar-EG-u-nu-latn when language is ar", () => {
    const now = Date.parse("2026-11-26T12:00:00.000Z");
    const fiveMinAgo = "2026-11-26T11:55:00.000Z";
    const resAr = formatAdminTimestamp(fiveMinAgo, now, "ar");
    expect(resAr).not.toBeNull();
    expect(resAr?.relative).toContain("5");
    expect(resAr?.relative).not.toMatch(/[٠-٩]/);
    expect(resAr?.exact).not.toMatch(/[٠-٩]/);

    const resEn = formatAdminTimestamp(fiveMinAgo, now, "en");
    expect(resEn?.relative).toContain("5 minutes ago");
  });
});
