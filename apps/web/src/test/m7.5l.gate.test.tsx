import {
  AUTH_EVENT_TYPES,
  ApiKeyDtoSchema,
  CreateApiKeyInputSchema,
  CreateWebhookInputSchema,
  JOB_KINDS,
  WebhookDtoSchema,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiKeysTab } from "@/features/settings/ApiKeysTab";
import { OpenApiDocsTab } from "@/features/settings/OpenApiDocsTab";
import { WebhooksTab } from "@/features/settings/WebhooksTab";
import {
  extractOpenApiEndpoints,
  filterOpenApiEndpoints,
  getApiKeyStatus,
  validateWebhookForm,
} from "@/features/settings/integrations-helpers";
import * as adminApi from "@/lib/api/admin";
import * as integrationsApi from "@/lib/api/integrations";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function wrap(ui: ReactElement): ReactElement {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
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
  return keys;
}

describe("M7.5l Web Gate (V105-V108)", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("V105: @erp/shared integration schemas, AUTH_EVENT_TYPES & JOB_KINDS validate contracts", () => {
    expect(JOB_KINDS).toContain("webhook");
    expect(AUTH_EVENT_TYPES).toContain("api_key_created");
    expect(AUTH_EVENT_TYPES).toContain("api_key_revoked");

    const parsedKeyInput = CreateApiKeyInputSchema.parse({
      userId: "11111111-1111-4111-8111-111111111111",
      name: "Sync Key",
    });
    expect(parsedKeyInput.scopes).toEqual(["read", "write"]);

    const parsedKeyDto = ApiKeyDtoSchema.parse({
      id: "22222222-2222-4222-8222-222222222222",
      userId: "11111111-1111-4111-8111-111111111111",
      name: "Sync Key",
      keyPrefix: "smk_abcdef12",
      scopes: ["read"],
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
      createdBy: null,
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    expect(parsedKeyDto.keyPrefix).toBe("smk_abcdef12");

    const parsedWebhookInput = CreateWebhookInputSchema.parse({
      name: "order_hook",
      label: "Order Hook",
      url: "https://hooks.example.com/orders",
      events: ["record.created"],
    });
    expect(parsedWebhookInput.enabled).toBe(true);

    const parsedWebhookDto = WebhookDtoSchema.parse({
      id: "wh_1",
      appId: null,
      modelId: null,
      name: "order_hook",
      label: "Order Hook",
      url: "https://hooks.example.com/orders",
      events: ["record.created"],
      enabled: true,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    });
    expect(parsedWebhookDto.revision).toBe(1);
  });

  it("V106: integrations-helpers handles API key status, webhook form validation & OpenAPI endpoint filtering", () => {
    const now = Date.parse("2026-12-02T12:00:00.000Z");
    expect(getApiKeyStatus({ revokedAt: null, expiresAt: null }, now)).toBe("active");
    expect(getApiKeyStatus({ revokedAt: "2026-12-01T00:00:00.000Z", expiresAt: null }, now)).toBe(
      "revoked",
    );
    expect(getApiKeyStatus({ revokedAt: null, expiresAt: "2026-12-01T00:00:00.000Z" }, now)).toBe(
      "expired",
    );

    expect(
      validateWebhookForm({
        name: "bad name!",
        label: "Test",
        url: "https://example.com",
        events: ["record.created"],
      }).ok,
    ).toBe(false);
    expect(
      validateWebhookForm({
        name: "good_name",
        label: "Test",
        url: "ftp://example.com",
        events: ["record.created"],
      }).ok,
    ).toBe(false);
    expect(
      validateWebhookForm({
        name: "good_name",
        label: "Test",
        url: "https://example.com/hook",
        events: ["record.created"],
      }).ok,
    ).toBe(true);

    const endpoints = extractOpenApiEndpoints({
      paths: {
        "/data/crm/deal": {
          get: { summary: "List Deal records", tags: ["CRM / Deal"] },
          post: { summary: "Create Deal record", tags: ["CRM / Deal"] },
        },
      },
    });
    expect(endpoints).toHaveLength(2);
    expect(filterOpenApiEndpoints(endpoints, "create")).toHaveLength(1);
    expect(filterOpenApiEndpoints(endpoints, "nonexistent")).toHaveLength(0);
  });

  it("V107: ApiKeysTab & WebhooksTab display one-time secrets and wipe them on close", async () => {
    const user = userEvent.setup();
    vi.spyOn(integrationsApi, "listApiKeys").mockResolvedValue([]);
    vi.spyOn(adminApi, "fetchAdminUsers").mockResolvedValue({
      data: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          email: "admin@example.com",
          displayName: "Admin",
          isActive: true,
          roles: ["admin"],
          companies: [],
          lastLoginAt: null,
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      page: { limit: 100, offset: 0, hasMore: false },
    });
    vi.spyOn(integrationsApi, "createApiKey").mockResolvedValue({
      apiKey: {
        id: "22222222-2222-4222-8222-222222222222",
        userId: "11111111-1111-4111-8111-111111111111",
        userEmail: "admin@example.com",
        userDisplayName: "Admin",
        name: "My Key",
        keyPrefix: "smk_testpref",
        scopes: ["read", "write"],
        expiresAt: null,
        revokedAt: null,
        lastUsedAt: null,
        createdBy: null,
        createdAt: "2026-12-02T00:00:00.000Z",
      },
      plainKey: "smk_testprefix_secret_value_12345",
    });

    const { unmount } = render(wrap(<ApiKeysTab />));
    await user.click(screen.getByRole("button", { name: /create api key/i }));
    await user.type(screen.getByLabelText(/key name/i), "My Key");
    await user.click(screen.getByRole("button", { name: /^create$/i }));

    await waitFor(() => {
      expect(screen.getByTestId("revealed-api-key")).toHaveTextContent(
        "smk_testprefix_secret_value_12345",
      );
    });

    await user.click(screen.getByRole("button", { name: /done/i }));
    expect(screen.queryByTestId("revealed-api-key")).not.toBeInTheDocument();
    unmount();

    vi.spyOn(integrationsApi, "listWebhooks").mockResolvedValue([]);
    vi.spyOn(integrationsApi, "createWebhook").mockResolvedValue({
      webhook: {
        id: "wh_1",
        appId: null,
        modelId: null,
        name: "order_hook",
        label: "Order Hook",
        url: "https://hooks.example.com/orders",
        events: ["record.created"],
        enabled: true,
        revision: 1,
        createdBy: null,
        updatedBy: null,
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      },
      signingSecret: "whsec_abcdef1234567890",
    });

    render(wrap(<WebhooksTab />));
    await user.click(screen.getByRole("button", { name: /create webhook/i }));
    await user.type(screen.getByLabelText(/api name/i), "order_hook");
    await user.type(screen.getByLabelText(/label/i), "Order Hook");
    await user.type(screen.getByLabelText(/endpoint url/i), "https://hooks.example.com/orders");
    await user.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.getByTestId("revealed-webhook-secret")).toHaveTextContent(
        "whsec_abcdef1234567890",
      );
    });
    await user.click(screen.getByRole("button", { name: /done/i }));
    expect(screen.queryByTestId("revealed-webhook-secret")).not.toBeInTheDocument();
  });

  it("V108: OpenApiDocsTab filters endpoints & en.json/ar.json have 100% key parity", async () => {
    const user = userEvent.setup();
    vi.spyOn(integrationsApi, "fetchMetaOpenApiSpec").mockResolvedValue({
      openapi: "3.1.0",
      paths: {
        "/data/crm/deal": {
          get: { summary: "List Deal records", tags: ["CRM / Deal"] },
        },
        "/data/crm/contact": {
          post: { summary: "Create Contact record", tags: ["CRM / Contact"] },
        },
      },
    });

    render(wrap(<OpenApiDocsTab />));
    await waitFor(() => {
      expect(screen.getByText("/data/crm/deal")).toBeInTheDocument();
      expect(screen.getByText("/data/crm/contact")).toBeInTheDocument();
    });

    await user.type(screen.getByPlaceholderText(/search endpoints/i), "contact");
    expect(screen.queryByText("/data/crm/deal")).not.toBeInTheDocument();
    expect(screen.getByText("/data/crm/contact")).toBeInTheDocument();

    const enKeys = new Set(collectKeys(en));
    const arKeys = new Set(collectKeys(ar));
    const missingInAr = [...enKeys].filter((k) => !arKeys.has(k));
    const missingInEn = [...arKeys].filter((k) => !enKeys.has(k));
    expect(missingInAr).toEqual([]);
    expect(missingInEn).toEqual([]);
  });
});
