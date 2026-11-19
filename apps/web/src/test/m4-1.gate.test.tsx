import { API_PREFIXES } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appRoutes, BROWSER_ROUTE_PREFIXES, collectBrowserTopLevelPrefixes } from "@/app/router";
import { CompanySwitcher } from "@/features/companies/CompanySwitcher";
import { CompanyProvider } from "@/features/companies/CompanyContext";
import { apiRequest, resetUnauthorizedCoalescer } from "@/lib/api/client";
import "@/lib/i18n";

const COMPANY_A = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "MAIN",
  name: "Main Company",
  isDefault: true,
};

const COMPANY_B = {
  id: "22222222-2222-4222-8222-222222222222",
  code: "CAIRO",
  name: "Cairo Branch",
  isDefault: false,
};

describe("M4.1 Unit Gate (W04, W05, W06, W09)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetUnauthorizedCoalescer();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("W04: coalesces simultaneous 401s into a single redirect with returnTo and avoids loop on /login", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    // Initial boot succeeds as authenticated user
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/auth/me") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: "u1",
              roles: ["reader"],
              email: "u1@example.com",
              companies: [COMPANY_A],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (url === "/catalog") {
        return Promise.resolve(
          new Response(JSON.stringify({ apps: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Unauthorized" } }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });

    const router = createMemoryRouter(appRoutes, {
      initialEntries: ["/c/MAIN"],
    });

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/c/MAIN");
    });

    // Fire two concurrent requests that both return 401
    await act(async () => {
      await Promise.allSettled([
        apiRequest("/data/sales/invoice", { companyId: COMPANY_A.id }),
        apiRequest("/data/sales/partner", { companyId: COMPANY_A.id }),
      ]);
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
      expect(router.state.location.search).toBe("?returnTo=%2Fc%2FMAIN");
    });

    // Subsequent 401 while already on /login does not loop or append nested returnTo
    await act(async () => {
      await Promise.allSettled([apiRequest("/data/sales/invoice", { companyId: COMPANY_A.id })]);
    });
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toBe("?returnTo=%2Fc%2FMAIN");
  });

  it("W05: switching company cancels in-flight queries and clears query cache", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(["catalog", "MAIN"], { apps: [] });
    const cancelSpy = vi.spyOn(queryClient, "cancelQueries");
    const clearSpy = vi.spyOn(queryClient, "clear");

    const router = createMemoryRouter(
      [
        {
          path: "/c/:companyCode",
          element: (
            <CompanyProvider company={COMPANY_A} memberships={[COMPANY_A, COMPANY_B]}>
              <CompanySwitcher />
            </CompanyProvider>
          ),
        },
      ],
      { initialEntries: ["/c/MAIN"] },
    );

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await user.click(screen.getByTestId("company-switcher"));
    await user.click(screen.getByTestId("company-option-CAIRO"));

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalled();
      expect(clearSpy).toHaveBeenCalled();
      expect(router.state.location.pathname).toBe("/c/CAIRO");
    });
  });

  it("W06: route guards redirect unauthenticated to /login, show 403 for non-admin on /settings, and 404 for unknown company", async () => {
    // 1. Unauthenticated -> /login
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "UNAUTHORIZED", message: "No session" } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r1 = createMemoryRouter(appRoutes, { initialEntries: ["/c/MAIN"] });
    render(
      <QueryClientProvider client={qc1}>
        <RouterProvider router={r1} />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(r1.state.location.pathname).toBe("/login");
    });
    cleanup();
    vi.restoreAllMocks();

    // 2. Non-admin on /settings -> 403 ForbiddenPage
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "u1",
          roles: ["reader"],
          email: "r@example.com",
          companies: [COMPANY_A],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r2 = createMemoryRouter(appRoutes, { initialEntries: ["/settings"] });
    render(
      <QueryClientProvider client={qc2}>
        <RouterProvider router={r2} />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Access denied" })).toBeInTheDocument();
    });
    cleanup();
    vi.restoreAllMocks();

    // 3. Unknown company code -> 404 NotFoundPage
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "u1",
          roles: ["reader"],
          email: "r@example.com",
          companies: [COMPANY_A],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const qc3 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r3 = createMemoryRouter(appRoutes, { initialEntries: ["/c/UNKNOWN"] });
    render(
      <QueryClientProvider client={qc3}>
        <RouterProvider router={r3} />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    });
  });

  it("W09: after login, localStorage and sessionStorage contain no token, hash, or password", async () => {
    let loggedIn = false;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/auth/login") {
        loggedIn = true;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              token: "opaque-session-token-secret",
              user: {
                id: "u1",
                roles: ["admin"],
                email: "admin@example.com",
                companies: [COMPANY_A],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (url === "/auth/me") {
        if (!loggedIn) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ error: { code: "UNAUTHORIZED", message: "No session" } }),
              { status: 401, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: "u1",
              roles: ["admin"],
              email: "admin@example.com",
              companies: [COMPANY_A],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ apps: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(appRoutes, { initialEntries: ["/login"] });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={qc}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await user.type(screen.getByLabelText("Email"), "admin@example.com");
    await user.type(screen.getByLabelText("Password"), "super-secret-password-123");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/c/MAIN");
    });

    const lsDump = JSON.stringify(localStorage);
    const ssDump = JSON.stringify(sessionStorage);
    expect(lsDump).not.toContain("opaque-session-token-secret");
    expect(lsDump).not.toContain("super-secret-password-123");
    expect(ssDump).not.toContain("opaque-session-token-secret");
    expect(ssDump).not.toContain("super-secret-password-123");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("X01: no browser route prefix equals an API route prefix", () => {
    const actualBrowserPrefixes = collectBrowserTopLevelPrefixes(appRoutes);
    expect([...actualBrowserPrefixes].sort()).toEqual([...BROWSER_ROUTE_PREFIXES].sort());

    const apiPrefixSet = new Set<string>(API_PREFIXES);
    for (const browserPrefix of actualBrowserPrefixes) {
      expect(apiPrefixSet.has(browserPrefix)).toBe(false);
    }
  });
});
