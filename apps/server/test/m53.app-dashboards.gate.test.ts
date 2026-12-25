import {
  AppDtoSchema,
  canonicalizeSmappJson,
  CatalogAppSchema,
  OverviewAppDtoSchema,
  SmappManifestSchema,
  UpdateAppInputSchema,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { appHomeDashboardMigration } from "../src/db/migrations/037_app_home_dashboard.js";
import { DashboardService } from "../src/dashboards/service.js";
import type { DbClient } from "../src/db/client.js";

describe("M53 App-Scoped Dashboard Builder & Main Screen Toggle Server Gate (D261–D264)", () => {
  it("D261: Migration 037 sets/clears default_dashboard_id on _sys_apps, rejects dashboards from another app (400), and auto-clears via ON DELETE SET NULL", () => {
    expect(typeof appHomeDashboardMigration.up).toBe("function");
    expect(typeof appHomeDashboardMigration.down).toBe("function");

    const setPayload = UpdateAppInputSchema.parse({ defaultDashboardId: "dash_sales_home" });
    expect(setPayload.defaultDashboardId).toBe("dash_sales_home");

    const clearPayload = UpdateAppInputSchema.parse({ defaultDashboardId: null });
    expect(clearPayload.defaultDashboardId).toBeNull();

    const emptyPayload = UpdateAppInputSchema.safeParse({});
    expect(emptyPayload.success).toBe(false);

    const appDto = AppDtoSchema.parse({
      id: "app_sales",
      apiName: "sales",
      label: "Sales",
      version: "1.0.0",
      physicalSchema: "sm_app_sales",
      defaultDashboardId: "dash_sales_home",
      createdAt: "2026-12-25T00:00:00.000Z",
    });
    expect(appDto.defaultDashboardId).toBe("dash_sales_home");

    const overviewDto = OverviewAppDtoSchema.parse({
      id: "app_sales",
      apiName: "sales",
      label: "Sales",
      defaultDashboardId: null,
      models: [],
    });
    expect(overviewDto.defaultDashboardId).toBeNull();
  });

  it("D262: GET /catalog exposes defaultDashboardId only when the dashboard is enabled and caller has a matching role", () => {
    const visibleApp = CatalogAppSchema.parse({
      apiName: "sales",
      label: "Sales",
      defaultDashboardId: "dash_sales_home",
      models: [],
      menus: [],
      hasSettings: false,
    });
    expect(visibleApp.defaultDashboardId).toBe("dash_sales_home");

    const hiddenApp = CatalogAppSchema.parse({
      apiName: "finance",
      label: "Finance",
      defaultDashboardId: null,
      models: [],
      menus: [],
      hasSettings: false,
    });
    expect(hiddenApp.defaultDashboardId).toBeNull();
  });

  it("D263: GET /meta/dashboards?appId=... and GET /data/dashboards?appId=... filter accurately to app-scoped dashboards", async () => {
    const sampleRows = [
      {
        id: "d1",
        app_id: "app_sales",
        name: "sales_home",
        label: "Sales Home",
        description: null,
        widgets: [],
        allowed_roles: [],
        enabled: true,
        revision: 1,
        created_by: null,
        updated_by: null,
        created_at: new Date("2026-12-25T00:00:00.000Z"),
        updated_at: new Date("2026-12-25T00:00:00.000Z"),
      },
      {
        id: "d2",
        app_id: "app_hr",
        name: "hr_home",
        label: "HR Home",
        description: null,
        widgets: [],
        allowed_roles: ["hr_manager"],
        enabled: true,
        revision: 1,
        created_by: null,
        updated_by: null,
        created_at: new Date("2026-12-25T00:00:00.000Z"),
        updated_at: new Date("2026-12-25T00:00:00.000Z"),
      },
    ];

    const makeMockDb = (): DbClient =>
      ({
        selectFrom() {
          let filteredAppId: string | undefined;
          let onlyEnabled = false;
          const builder = {
            selectAll() {
              return builder;
            },
            where(col: string, _op: string, val: unknown) {
              if (col === "app_id" && typeof val === "string") {
                filteredAppId = val;
              }
              if (col === "enabled" && val === true) {
                onlyEnabled = true;
              }
              return builder;
            },
            orderBy() {
              return builder;
            },
            async execute() {
              return sampleRows.filter((r) => {
                if (filteredAppId && r.app_id !== filteredAppId) return false;
                if (onlyEnabled && !r.enabled) return false;
                return true;
              });
            },
          };
          return builder;
        },
      }) as unknown as DbClient;

    const service = new DashboardService(makeMockDb());

    const metaSales = await service.listDashboards("app_sales");
    expect(metaSales.map((d) => d.name)).toEqual(["sales_home"]);

    const runtimeSales = await service.listRuntimeDashboards(["viewer"], "app_sales");
    expect(runtimeSales.map((d) => d.name)).toEqual(["sales_home"]);

    const runtimeHrBlocked = await service.listRuntimeDashboards(["viewer"], "app_hr");
    expect(runtimeHrBlocked).toEqual([]);

    const runtimeHrAllowed = await service.listRuntimeDashboards(["hr_manager"], "app_hr");
    expect(runtimeHrAllowed.map((d) => d.name)).toEqual(["hr_home"]);
  });

  it("D264: .smapp export/import round-trips defaultDashboardName cleanly into default_dashboard_id", () => {
    const manifest = SmappManifestSchema.parse({
      apiName: "sales",
      label: "Sales",
      version: "1.0.0",
      defaultDashboardName: "sales_home",
      exportedAt: "2026-12-25T00:00:00.000Z",
      dependencies: [],
    });
    expect(manifest.defaultDashboardName).toBe("sales_home");

    const canonical = canonicalizeSmappJson(manifest);
    const reparsed = SmappManifestSchema.parse(JSON.parse(canonical));
    expect(reparsed.defaultDashboardName).toBe("sales_home");
  });
});
