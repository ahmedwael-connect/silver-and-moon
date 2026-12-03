import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import * as meApi from "@/lib/api/me";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { applyTheme, parseStoredTheme, THEME_STORAGE_KEY } from "@/lib/theme";
import { AccountSecurityPage } from "@/routes/account-security";

function wrap(ui: ReactElement): ReactElement {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

function collectPlaceholders(obj: Record<string, unknown>, prefix = ""): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, collectPlaceholders(v as Record<string, unknown>, next));
    } else if (typeof v === "string") {
      const matches = [...v.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] ?? "").sort();
      if (matches.length > 0) {
        out[next] = matches;
      }
    }
  }
  return out;
}

describe("M10 Dark Mode & Account Security Web Unit Gate (V125-V128)", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    await i18n.changeLanguage("en");
  });

  it("V125: Theme storage codec, applyTheme, and ThemeSwitcher toggle .dark class and persist erp:theme", async () => {
    expect(parseStoredTheme(null)).toBe("system");
    expect(parseStoredTheme("bogus")).toBe("system");
    expect(parseStoredTheme("dark")).toBe("dark");
    expect(parseStoredTheme("light")).toBe("light");

    expect(applyTheme("dark")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(applyTheme("light")).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    const user = userEvent.setup();
    render(wrap(<ThemeSwitcher />));

    await user.click(screen.getByTestId("theme-switcher"));
    await user.click(await screen.findByTestId("theme-option-dark"));

    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("V126: AccountSecurityPage renders sessions inside a keyboard-focusable region with Current badge and triggers revoke mutations", async () => {
    const user = userEvent.setup();
    vi.spyOn(meApi, "listMySessions").mockResolvedValue({
      data: [
        {
          id: "sess-current",
          ipAddress: "127.0.0.1",
          userAgent: "Chromium/130",
          createdAt: "2026-12-03T10:00:00.000Z",
          expiresAt: "2026-12-17T10:00:00.000Z",
          isCurrent: true,
        },
        {
          id: "sess-other",
          ipAddress: "10.0.0.5",
          userAgent: "Firefox/132",
          createdAt: "2026-12-02T10:00:00.000Z",
          expiresAt: "2026-12-16T10:00:00.000Z",
          isCurrent: false,
        },
      ],
    });
    const revokeOneSpy = vi.spyOn(meApi, "revokeMySession").mockResolvedValue();
    const revokeOthersSpy = vi
      .spyOn(meApi, "revokeOtherSessions")
      .mockResolvedValue({ ok: true, revokedCount: 1 });

    render(wrap(<AccountSecurityPage />));

    const region = await screen.findByRole("region", { name: "Active sessions" });
    expect(region).toHaveAttribute("tabIndex", "0");
    expect(screen.getByTestId("current-session-badge")).toHaveTextContent("Current");

    await user.click(screen.getByTestId("revoke-session-btn"));
    await waitFor(() => expect(revokeOneSpy).toHaveBeenCalledWith("sess-other"));

    await user.click(screen.getByTestId("revoke-other-sessions-btn"));
    await waitFor(() => expect(revokeOthersSpy).toHaveBeenCalledTimes(1));
  });

  it("V127: AccountSecurityPage Change Password form validates mismatch/length and submits POST /me/password", async () => {
    const user = userEvent.setup();
    vi.spyOn(meApi, "listMySessions").mockResolvedValue({ data: [] });
    const changePwSpy = vi.spyOn(meApi, "changeOwnPassword").mockResolvedValue();

    render(wrap(<AccountSecurityPage />));

    await user.type(await screen.findByLabelText("Current password"), "OldPassword!123");
    await user.type(screen.getByLabelText("New password"), "NewStrongPass!123");
    await user.type(screen.getByLabelText("Confirm new password"), "DifferentPass!123");
    await user.click(screen.getByTestId("account-change-password-submit"));

    expect(await screen.findByRole("alert")).toHaveTextContent("New passwords do not match.");
    expect(changePwSpy).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Confirm new password"));
    await user.type(screen.getByLabelText("Confirm new password"), "NewStrongPass!123");
    await user.click(screen.getByTestId("account-change-password-submit"));

    await waitFor(() => expect(changePwSpy).toHaveBeenCalledTimes(1));
    expect(changePwSpy.mock.calls[0]?.[0]).toEqual({
      currentPassword: "OldPassword!123",
      newPassword: "NewStrongPass!123",
    });
  });

  it("V128: en.json and ar.json maintain 100% key and interpolation placeholder parity", () => {
    const enKeys = collectKeys(en as Record<string, unknown>);
    const arKeys = collectKeys(ar as Record<string, unknown>);
    expect(arKeys).toEqual(enKeys);

    const enPlaceholders = collectPlaceholders(en as Record<string, unknown>);
    const arPlaceholders = collectPlaceholders(ar as Record<string, unknown>);
    expect(arPlaceholders).toEqual(enPlaceholders);
  });
});
