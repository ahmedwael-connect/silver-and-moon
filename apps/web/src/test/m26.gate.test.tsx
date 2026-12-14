import { ERROR_CODES } from "@erp/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as dbManagerApi from "@/lib/api/db-manager";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { DbManagerPage } from "@/routes/db-manager";
import { LoginPage } from "@/routes/login";

const mockLogin = vi.fn();

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    isBooting: false,
    login: mockLogin,
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && "name" in opts) return `${key}:${String(opts.name)}`;
      if (opts && "count" in opts) return `${key}:${String(opts.count)}`;
      if (opts && "version" in opts) return `${key}:${String(opts.version)}`;
      return key;
    },
    i18n: { language: "en", changeLanguage: vi.fn() },
  }),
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

describe("M26 Database Manager & Login DB Selector (V175–V178)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockLogin.mockReset();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("V175: LoginPage hides DB selector in single-DB mode and hides Manage Databases link when disabled", async () => {
    vi.spyOn(dbManagerApi, "fetchPublicDatabases").mockResolvedValue({
      databases: ["erp_dev"],
      defaultDatabase: "erp_dev",
      enabled: false,
    });

    render(
      <MemoryRouter initialEntries={["/login"]}>
        <LoginPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(dbManagerApi.fetchPublicDatabases).toHaveBeenCalledTimes(1);
    });

    expect(screen.queryByTestId("login-db-select")).toBeNull();
    expect(screen.queryByTestId("login-manage-databases-link")).toBeNull();
  });

  it("V176: LoginPage shows DB selector when >1 DB exists, shows Manage Databases link when enabled, and submits selected database", async () => {
    vi.spyOn(dbManagerApi, "fetchPublicDatabases").mockResolvedValue({
      databases: ["erp_dev", "tenant_a"],
      defaultDatabase: "erp_dev",
      enabled: true,
    });
    mockLogin.mockResolvedValue({ id: "u1", roles: ["admin"] });

    render(
      <MemoryRouter initialEntries={["/login"]}>
        <LoginPage />
      </MemoryRouter>,
    );

    const select = await screen.findByTestId("login-db-select");
    expect(select).toBeTruthy();
    expect(screen.getByTestId("login-manage-databases-link")).toBeTruthy();

    fireEvent.change(select, { target: { value: "tenant_a" } });
    fireEvent.change(screen.getByLabelText("auth.email"), {
      target: { value: "admin@tenant-a.test" },
    });
    fireEvent.change(screen.getByLabelText("auth.password"), {
      target: { value: "Password123456!" },
    });
    const form = select.closest("form");
    expect(form).not.toBeNull();
    if (form) {
      fireEvent.submit(form);
    }

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith("admin@tenant-a.test", "Password123456!", "tenant_a");
    });
  });

  it("V177: DbManagerPage unlocks in React memory only (never localStorage/sessionStorage) and protects default DB from delete", async () => {
    vi.spyOn(dbManagerApi, "listManagedDatabases").mockResolvedValue([
      {
        name: "erp_dev",
        isDefault: true,
        platformVersion: "2.0.0",
        companyCount: 1,
        userCount: 2,
      },
      {
        name: "tenant_a",
        isDefault: false,
        platformVersion: "2.0.0",
        companyCount: 1,
        userCount: 1,
      },
    ]);

    render(
      <MemoryRouter initialEntries={["/db/manager"]}>
        <DbManagerPage />
      </MemoryRouter>,
    );

    const masterInput = screen.getByTestId("db-manager-master-password");
    fireEvent.change(masterInput, { target: { value: "super-secret-master-pw" } });
    const form = masterInput.closest("form");
    expect(form).not.toBeNull();
    if (form) {
      fireEvent.submit(form);
    }

    await screen.findByTestId("db-card-erp_dev");
    expect(screen.getByTestId("db-card-tenant_a")).toBeTruthy();

    const defaultDeleteBtn = screen.getByTestId("db-delete-erp_dev") as HTMLButtonElement;
    const tenantDeleteBtn = screen.getByTestId("db-delete-tenant_a") as HTMLButtonElement;
    expect(defaultDeleteBtn.disabled).toBe(true);
    expect(tenantDeleteBtn.disabled).toBe(false);

    const lsDump = JSON.stringify(localStorage);
    const ssDump = JSON.stringify(sessionStorage);
    expect(lsDump).not.toContain("super-secret-master-pw");
    expect(ssDump).not.toContain("super-secret-master-pw");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("V178: DbManagerPage create/delete flows and EN/AR i18n parity for M26 keys", async () => {
    const listSpy = vi.spyOn(dbManagerApi, "listManagedDatabases").mockResolvedValue([
      {
        name: "erp_dev",
        isDefault: true,
        platformVersion: "2.0.0",
        companyCount: 1,
        userCount: 1,
      },
    ]);
    const createSpy = vi.spyOn(dbManagerApi, "createManagedDatabase").mockResolvedValue({
      name: "tenant_b",
      isDefault: false,
      platformVersion: "2.0.0",
      companyCount: 1,
      userCount: 1,
    });
    const deleteSpy = vi
      .spyOn(dbManagerApi, "deleteManagedDatabase")
      .mockResolvedValue({ deleted: "tenant_b" });

    render(
      <MemoryRouter initialEntries={["/db/manager"]}>
        <DbManagerPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByTestId("db-manager-master-password"), {
      target: { value: "super-secret-master-pw" },
    });
    fireEvent.click(screen.getByTestId("db-manager-unlock-btn"));
    await screen.findByTestId("db-card-erp_dev");

    listSpy.mockResolvedValue([
      {
        name: "erp_dev",
        isDefault: true,
        platformVersion: "2.0.0",
        companyCount: 1,
        userCount: 1,
      },
      {
        name: "tenant_b",
        isDefault: false,
        platformVersion: "2.0.0",
        companyCount: 1,
        userCount: 1,
      },
    ]);

    fireEvent.click(screen.getByTestId("db-manager-create-btn"));
    fireEvent.change(screen.getByTestId("create-db-name"), { target: { value: "tenant_b" } });
    fireEvent.change(screen.getByTestId("create-admin-email"), {
      target: { value: "admin@tenant-b.test" },
    });
    fireEvent.change(screen.getByTestId("create-admin-password"), {
      target: { value: "TenantBPassword123!" },
    });
    fireEvent.click(screen.getByTestId("create-db-submit-btn"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        masterPassword: "super-secret-master-pw",
        dbName: "tenant_b",
        adminEmail: "admin@tenant-b.test",
        adminPassword: "TenantBPassword123!",
      });
    });

    await screen.findByTestId("db-card-tenant_b");
    fireEvent.click(screen.getByTestId("db-delete-tenant_b"));
    fireEvent.change(screen.getByTestId("delete-confirm-db-name"), {
      target: { value: "tenant_b" },
    });
    fireEvent.click(screen.getByTestId("delete-db-submit-btn"));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith({
        masterPassword: "super-secret-master-pw",
        dbName: "tenant_b",
        confirmDbName: "tenant_b",
      });
    });

    // Verify 100% EN/AR parity and M26 error keys
    const enKeys = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arKeys = flattenKeysWithPlaceholders(ar as Record<string, unknown>);
    expect(Array.from(enKeys.keys()).sort()).toEqual(Array.from(arKeys.keys()).sort());
    for (const code of ERROR_CODES) {
      expect(enKeys.has(`errors.${code}`)).toBe(true);
      expect(arKeys.has(`errors.${code}`)).toBe(true);
    }
  });
});
