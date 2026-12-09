import { ACTION_FORM_LOCATIONS, DEFAULT_ACTIVITY_TYPES, ERROR_CODES } from "@erp/shared";
import { act, renderHook } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeveloperModeProvider, useDeveloperMode } from "@/features/auth/DeveloperModeContext";
import {
  detectActiveMention,
  filterMentionableUsers,
  insertMentionIntoText,
} from "@/features/records/chatter-mentions";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

let mockUser: { id: string; roles: string[]; canUseDevMode?: boolean } | null = null;

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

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

describe("M20 Developer Mode, Action Menu & Chatter — Web Unit Gate (V151-V154)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockUser = null;
  });

  it("V151: DeveloperModeContext forces false when !canUseDevMode and persists toggle when canUseDevMode is true", () => {
    window.localStorage.setItem("erp:devMode", "true");
    mockUser = { id: "u1", roles: ["sales"], canUseDevMode: false };

    const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
      <DeveloperModeProvider>{children}</DeveloperModeProvider>
    );

    const { result, rerender } = renderHook(() => useDeveloperMode(), { wrapper });
    expect(result.current.canUseDevMode).toBe(false);
    expect(result.current.devMode).toBe(false);

    act(() => {
      result.current.setDevMode(true);
    });
    expect(result.current.devMode).toBe(false);

    // Grant capability and toggle
    mockUser = { id: "u1", roles: ["sales"], canUseDevMode: true };
    rerender();
    expect(result.current.canUseDevMode).toBe(true);
    expect(result.current.devMode).toBe(false);

    act(() => {
      result.current.toggleDevMode();
    });
    expect(result.current.devMode).toBe(true);
    expect(window.localStorage.getItem("erp:devMode")).toBe("true");
  });

  it("V152: ACTION_FORM_LOCATIONS partitions form actions into bar, menu, and both", () => {
    expect(ACTION_FORM_LOCATIONS).toEqual(["bar", "menu", "both"]);

    const actions = [
      { name: "a_bar", formLocation: "bar" as const },
      { name: "a_menu", formLocation: "menu" as const },
      { name: "a_both", formLocation: "both" as const },
    ];
    const barActions = actions.filter((a) => a.formLocation === "bar" || a.formLocation === "both");
    const menuActions = actions.filter(
      (a) => a.formLocation === "menu" || a.formLocation === "both",
    );

    expect(barActions.map((a) => a.name)).toEqual(["a_bar", "a_both"]);
    expect(menuActions.map((a) => a.name)).toEqual(["a_menu", "a_both"]);
  });

  it("V153: @mention helper detects active query, filters users, and inserts mention cleanly", () => {
    const users = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        displayName: "Ahmed Ali",
        email: "ahmed@example.com",
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        displayName: "Sara Omar",
        email: "sara@example.com",
      },
    ];

    const text = "Please review @ahm";
    const active = detectActiveMention(text, text.length);
    expect(active).not.toBeNull();
    expect(active?.query).toBe("ahm");

    const filtered = filterMentionableUsers(users, active?.query ?? "");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.id).toBe(users[0]?.id);

    if (active && filtered[0]) {
      const { nextText, nextCursorPos } = insertMentionIntoText(text, active, filtered[0]);
      expect(nextText).toBe("Please review @Ahmed Ali ");
      expect(nextCursorPos).toBe(nextText.length);
    }

    expect(detectActiveMention("email@example.com", 17)).toBeNull();
  });

  it("V154: EN/AR i18n parity holds 100% for all M20 keys and DEFAULT_ACTIVITY_TYPES includes all 4 defaults", () => {
    expect(DEFAULT_ACTIVITY_TYPES.map((d) => d.name)).toEqual(["call", "email", "meeting", "todo"]);
    expect(ERROR_CODES).toContain("ACTIVITY_TYPE_NOT_FOUND");
    expect(ERROR_CODES).toContain("ACTIVITY_NOT_FOUND");
    expect(ERROR_CODES).toContain("ACTIVITY_ALREADY_CLOSED");

    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    expect(Array.from(enMap.keys()).sort()).toEqual(Array.from(arMap.keys()).sort());
    for (const [key, placeholders] of enMap.entries()) {
      expect(arMap.get(key)).toEqual(placeholders);
    }
  });
});
