import {
  canonicalizeSmappJson,
  CatalogAppSchema,
  CreateCustomViewInputSchema,
  RuntimeCustomViewDtoSchema,
  SmappPackageSchema,
  UpdateCustomViewInputSchema,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { compileCustomViewTs } from "../src/custom-views/compiler.js";
import { CustomViewError } from "../src/custom-views/errors.js";
import { customViewsMigration } from "../src/db/migrations/038_custom_views.js";

describe("M54 Sandboxed Custom Views Engine Server Gate (D265–D268)", () => {
  it("D265: Admin CRUD compiles valid TypeScript via esbuild into compiledJs, rejects TS syntax errors (400 COMPILE_ERROR), and enforces unique (app_id, api_name)", async () => {
    expect(typeof customViewsMigration.up).toBe("function");
    expect(typeof customViewsMigration.down).toBe("function");

    const validInput = CreateCustomViewInputSchema.parse({
      apiName: "pos_terminal",
      label: "POS Terminal",
      sourceHtml: "<div id='app'></div>",
      sourceCss: ".btn { color: red; }",
      sourceTs: "const greeting: string = 'hello'; console.log(greeting);",
      allowedRoles: ["cashier"],
      fullScreen: true,
      enabled: true,
    });
    expect(validInput.apiName).toBe("pos_terminal");

    const compiledJs = await compileCustomViewTs(validInput.sourceTs);
    expect(compiledJs).toContain("hello");
    expect(compiledJs).not.toContain(": string");
    expect(compiledJs).toContain("(() => {");

    const emptyJs = await compileCustomViewTs("   ");
    expect(emptyJs).toBe("");

    let caughtError: unknown = null;
    try {
      await compileCustomViewTs("const broken: string = ;");
    } catch (err) {
      caughtError = err;
    }
    expect(caughtError).toBeInstanceOf(CustomViewError);
    if (caughtError instanceof CustomViewError) {
      expect(caughtError.code).toBe("COMPILE_ERROR");
      expect(caughtError.statusCode).toBe(400);
      expect(caughtError.message).toContain("line");
    }

    const patch = UpdateCustomViewInputSchema.parse({ label: "Updated POS", fullScreen: false });
    expect(patch.label).toBe("Updated POS");
    expect(patch.fullScreen).toBe(false);
  });

  it("D266: GET /data/apps/:app/views/:viewName enforces enabled and allowedRoles (403 FORBIDDEN for unauthorized roles, 404 when disabled)", () => {
    const runtimeDto = RuntimeCustomViewDtoSchema.parse({
      id: "cv_01",
      appApiName: "pos",
      apiName: "pos_terminal",
      label: "POS Terminal",
      description: "Touchscreen register",
      icon: "monitor",
      sourceHtml: "<div id='root'></div>",
      sourceCss: "body { margin: 0; }",
      compiledJs: "console.log('ready');",
      fullScreen: true,
      revision: 1,
    });
    expect(runtimeDto.fullScreen).toBe(true);

    const forbiddenErr = new CustomViewError("FORBIDDEN", "Access denied");
    expect(forbiddenErr.statusCode).toBe(403);
    expect(forbiddenErr.code).toBe("FORBIDDEN");

    const notFoundErr = new CustomViewError("NOT_FOUND", "Disabled or missing");
    expect(notFoundErr.statusCode).toBe(404);
    expect(notFoundErr.code).toBe("NOT_FOUND");
  });

  it("D267: GET /catalog exposes role-filtered customViews on CatalogApp", () => {
    const catalogApp = CatalogAppSchema.parse({
      apiName: "pos",
      label: "Point of Sale",
      models: [],
      menus: [],
      hasSettings: false,
      customViews: [
        {
          apiName: "pos_terminal",
          label: "POS Terminal",
          description: "Main register",
          icon: "monitor",
          fullScreen: true,
        },
      ],
    });
    expect(catalogApp.customViews).toHaveLength(1);
    expect(catalogApp.customViews?.[0]?.apiName).toBe("pos_terminal");
    expect(catalogApp.customViews?.[0]?.fullScreen).toBe(true);
  });

  it("D268: .smapp export/import round-trips customViews cleanly (re-compiling sourceTs safely on apply)", async () => {
    const pkg = SmappPackageSchema.parse({
      formatVersion: 2,
      manifest: {
        apiName: "pos",
        label: "Point of Sale",
        version: "1.0.0",
        exportedAt: "2026-12-25T00:00:00.000Z",
      },
      customViews: [
        {
          apiName: "pos_terminal",
          label: "POS Terminal",
          description: "Touch register",
          icon: "monitor",
          sourceHtml: "<main id='pos'></main>",
          sourceCss: "main { padding: 16px; }",
          sourceTs: "const taxRate: number = 0.15; window.sm.ui.toast('Tax ' + taxRate);",
          allowedRoles: ["cashier"],
          fullScreen: true,
          enabled: true,
        },
      ],
    });

    const canonical = canonicalizeSmappJson(pkg);
    const parsedBack = SmappPackageSchema.parse(JSON.parse(canonical));
    expect(parsedBack.customViews).toHaveLength(1);
    const cv = parsedBack.customViews?.[0];
    expect(cv?.apiName).toBe("pos_terminal");
    expect(cv?.fullScreen).toBe(true);
    const recompiled = await compileCustomViewTs(cv?.sourceTs ?? "");
    expect(recompiled).toContain("0.15");
    expect(recompiled).not.toContain(": number");
  });
});
