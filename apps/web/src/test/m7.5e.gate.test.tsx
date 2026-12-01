import { ERROR_CODES } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import {
  formatUnreadBadge,
  getSafeNotificationLink,
  validateTestEmailForm,
} from "@/features/notifications/notifications-helpers";
import * as notificationsApi from "@/lib/api/notifications";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { SettingsNotificationsPage } from "@/routes/settings-notifications";

function collectPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{[^}]+\}\}/g);
  return matches ? [...matches].sort() : [];
}

function flattenKeys(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      out[key] = v;
    } else if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, key));
    }
  }
  return out;
}

function renderWithProviders(ui: ReactElement): void {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

describe("M7.5e Web Unit Gate (V77-V80)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V77: notifications-helpers formatUnreadBadge, getSafeNotificationLink, and validateTestEmailForm", () => {
    expect(formatUnreadBadge(0)).toBeNull();
    expect(formatUnreadBadge(-3)).toBeNull();
    expect(formatUnreadBadge(5)).toBe("5");
    expect(formatUnreadBadge(99)).toBe("99");
    expect(formatUnreadBadge(120)).toBe("99+");

    expect(getSafeNotificationLink("/c/MAIN/apps/crm/ticket/1")).toBe("/c/MAIN/apps/crm/ticket/1");
    expect(getSafeNotificationLink("https://evil.example.com")).toBeNull();
    expect(getSafeNotificationLink("//evil.example.com")).toBeNull();
    expect(getSafeNotificationLink("javascript:alert(1)")).toBeNull();
    expect(getSafeNotificationLink("/\\evil")).toBeNull();
    expect(getSafeNotificationLink(null)).toBeNull();

    expect(validateTestEmailForm({ to: "not-an-email" })).toEqual({ ok: false, field: "to" });
    expect(validateTestEmailForm({ to: "owner@example.com", subject: "Hi", text: "Body" })).toEqual(
      {
        ok: true,
        data: { to: "owner@example.com", subject: "Hi", text: "Body" },
      },
    );
  });

  it("V78: NotificationBell renders unread badge, opens popover, and marks individual & all notifications read", async () => {
    const user = userEvent.setup();
    vi.spyOn(notificationsApi, "fetchUnreadNotificationCount").mockResolvedValue({
      unreadCount: 2,
    });
    vi.spyOn(notificationsApi, "listMyNotifications").mockResolvedValue({
      unreadCount: 2,
      notifications: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          userId: "user-1",
          companyId: null,
          title: "Ticket Assigned",
          body: "Ticket #42 assigned to you",
          variant: "info",
          linkPath: "/c/MAIN/apps/crm/ticket/42",
          readAt: null,
          createdAt: "2026-12-01T10:00:00.000Z",
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          userId: "user-1",
          companyId: null,
          title: "Build Complete",
          body: "All checks passed",
          variant: "success",
          linkPath: null,
          readAt: null,
          createdAt: "2026-12-01T09:00:00.000Z",
        },
      ],
    });
    const markReadSpy = vi.spyOn(notificationsApi, "markNotificationRead").mockResolvedValue({
      notification: {
        id: "11111111-1111-4111-8111-111111111111",
        userId: "user-1",
        companyId: null,
        title: "Ticket Assigned",
        body: "Ticket #42 assigned to you",
        variant: "info",
        linkPath: "/c/MAIN/apps/crm/ticket/42",
        readAt: "2026-12-01T10:05:00.000Z",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    });
    const markAllSpy = vi
      .spyOn(notificationsApi, "markAllNotificationsRead")
      .mockResolvedValue({ updatedCount: 2 });

    renderWithProviders(<NotificationBell />);

    const badge = await screen.findByTestId("notification-unread-badge");
    expect(badge.textContent).toBe("2");

    await user.click(screen.getByTestId("notification-bell-trigger"));
    expect(await screen.findByTestId("notification-popover")).toBeInTheDocument();
    expect(screen.getByText("Ticket Assigned")).toBeInTheDocument();

    await user.click(
      screen.getByTestId("notification-mark-read-11111111-1111-4111-8111-111111111111"),
    );
    await waitFor(() => {
      expect(markReadSpy).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111");
    });

    await user.click(screen.getByTestId("notification-mark-all-read"));
    await waitFor(() => {
      expect(markAllSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("V79: SettingsNotificationsPage renders safe SMTP status (zero secrets) and submits test email", async () => {
    const user = userEvent.setup();
    vi.spyOn(notificationsApi, "fetchSmtpStatus").mockResolvedValue({
      configured: false,
      host: null,
      port: null,
      secure: false,
      from: "Silver & Moon <noreply@localhost>",
    });
    const sendTestSpy = vi.spyOn(notificationsApi, "sendTestEmail").mockResolvedValue({
      jobId: "33333333-3333-4333-8333-333333333333",
      delivered: true,
      mode: "capture",
      messageId: "<capture-1@localhost>",
    });

    renderWithProviders(<SettingsNotificationsPage />);

    expect(await screen.findByTestId("smtp-configured-badge")).toBeInTheDocument();
    expect(screen.getByText("Silver & Moon <noreply@localhost>")).toBeInTheDocument();

    await user.type(screen.getByTestId("test-email-to"), "qa@example.com");
    await user.click(screen.getByTestId("test-email-submit"));

    await waitFor(() => {
      expect(sendTestSpy).toHaveBeenCalled();
      expect(sendTestSpy.mock.calls[0]?.[0]).toEqual({ to: "qa@example.com" });
    });
    expect(await screen.findByTestId("test-email-result")).toBeInTheDocument();
  });

  it("V80: en.json and ar.json include all M7.5e keys and errors.* codes with 100% placeholder parity", () => {
    const enFlat = flattenKeys(en as unknown as Record<string, unknown>);
    const arFlat = flattenKeys(ar as unknown as Record<string, unknown>);

    const enKeys = Object.keys(enFlat).sort();
    const arKeys = Object.keys(arFlat).sort();
    expect(enKeys).toEqual(arKeys);

    for (const key of enKeys) {
      expect(collectPlaceholders(enFlat[key] ?? "")).toEqual(
        collectPlaceholders(arFlat[key] ?? ""),
      );
    }

    for (const code of ERROR_CODES) {
      expect(enFlat[`errors.${code}`]).toBeTruthy();
      expect(arFlat[`errors.${code}`]).toBeTruthy();
    }

    expect(enFlat["notifications.inboxTitle"]).toBeTruthy();
    expect(enFlat["settings.notifications.title"]).toBeTruthy();
    expect(enFlat["settings.nav.notifications"]).toBeTruthy();
  });
});
