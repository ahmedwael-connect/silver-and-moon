import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/state/EmptyState";
import {
  getMonthStartUtcDateString,
  getTodayUtcDateString,
  loadChatterOpen,
  loadListDensity,
  loadPinnedViews,
  loadRecentRecords,
  pushRecentRecord,
  saveChatterOpen,
  saveListDensity,
  togglePinnedView,
} from "@/lib/workbench-prefs";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@/lib/i18n";

describe("M33 Lunar Workbench gate tests (V189-V194)", () => {
  it("V189: Badge renders semantic Lunar Workbench soft-tinted variants", () => {
    const { container } = render(
      <div>
        <Badge variant="success">OK</Badge>
        <Badge variant="warning">WARN</Badge>
        <Badge variant="info">INFO</Badge>
        <Badge variant="destructive">ERR</Badge>
      </div>,
    );
    expect(container.querySelector(".text-success")).not.toBeNull();
    expect(container.querySelector(".text-warning")).not.toBeNull();
    expect(container.querySelector(".text-info")).not.toBeNull();
    expect(container.querySelector(".text-destructive")).not.toBeNull();
  });

  it("V190: EmptyState renders illustrated empty state with primary action slot", () => {
    render(
      <I18nextProvider i18n={i18n}>
        <EmptyState
          title="No items"
          description="Create your first item."
          action={<button type="button">Create first record</button>}
        />
      </I18nextProvider>,
    );
    expect(screen.getByTestId("empty-state")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create first record" })).toBeInTheDocument();
  });

  it("V191: pushRecentRecord caps per-company history at 8 entries and deduplicates", () => {
    window.localStorage.clear();
    for (let i = 1; i <= 10; i += 1) {
      pushRecentRecord("ACME", {
        recordId: `rec-${i}`,
        appApiName: "crm",
        appLabel: "CRM",
        modelApiName: "contact",
        modelLabel: "Contact",
        displayName: `Contact ${i}`,
      });
    }
    const list = loadRecentRecords("ACME");
    expect(list).toHaveLength(8);
    expect(list[0]?.recordId).toBe("rec-10");
    expect(list[7]?.recordId).toBe("rec-3");

    // Re-pushing an existing record moves it to the top without increasing length
    pushRecentRecord("ACME", {
      recordId: "rec-5",
      appApiName: "crm",
      appLabel: "CRM",
      modelApiName: "contact",
      modelLabel: "Contact",
      displayName: "Contact 5",
    });
    const updated = loadRecentRecords("ACME");
    expect(updated).toHaveLength(8);
    expect(updated[0]?.recordId).toBe("rec-5");
    expect(loadRecentRecords("OTHER")).toHaveLength(0);
  });

  it("V192: togglePinnedView adds and removes pinned views per company", () => {
    window.localStorage.clear();
    const view = {
      id: "view-1",
      appApiName: "crm",
      modelApiName: "contact",
      modelLabel: "Contact",
      name: "My Contacts",
      search: "?q=alice",
    };
    togglePinnedView("ACME", view);
    expect(loadPinnedViews("ACME")).toHaveLength(1);
    expect(loadPinnedViews("OTHER")).toHaveLength(0);

    togglePinnedView("ACME", view);
    expect(loadPinnedViews("ACME")).toHaveLength(0);
  });

  it("V193: list density and chatter open preferences persist cleanly", () => {
    window.localStorage.clear();
    expect(loadListDensity()).toBe("comfortable");
    saveListDensity("compact");
    expect(loadListDensity()).toBe("compact");

    expect(loadChatterOpen()).toBe(false);
    saveChatterOpen(true);
    expect(loadChatterOpen()).toBe(true);
  });

  it("V194: dynamic UTC preset date helpers return valid ISO date strings", () => {
    const today = getTodayUtcDateString();
    const monthStart = getMonthStartUtcDateString();
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(monthStart).toMatch(/^\d{4}-\d{2}-01$/);
    expect(today.slice(0, 7)).toBe(monthStart.slice(0, 7));
  });
});
