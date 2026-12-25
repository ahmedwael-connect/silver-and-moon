import { describe, expect, it } from "vitest";
import {
  action,
  compileAppDefinition,
  decompileSmappToTs,
  defineApp,
  defineModel,
  extendModel,
  extractHandlerBody,
  field,
  script,
  type InferModelFields,
} from "../src/index.js";

describe("@silvermoon/sdk", () => {
  it("compiles defineApp, defineModel, field.* builders, inline sequences, hooks, and actions", () => {
    const orderModel = defineModel("sales_order", {
      label: "Sales Order",
      scope: "company",
      fields: {
        order_number: field.string("Order Number", {
          required: true,
          unique: true,
          sequence: "SO-{YYYY}-{####}",
        }),
        title: field.text("Title", { required: true }),
        qty: field.integer("Qty", { min: 1, defaultValue: 1 }),
        amount: field.currency("Amount", { currency: "USD" }),
        rate: field.decimal("Rate", { precision: 12, scale: 4 }),
        active: field.boolean("Active", { default: true }),
        order_date: field.date("Order Date"),
        confirmed_at: field.datetime("Confirmed At"),
        status: field.select("Status", {
          options: ["draft", "confirmed"],
          defaultValue: "draft",
        }),
        email: field.email("Customer Email"),
        website: field.url("Website"),
        phone: field.phone("Phone"),
        meta: field.json("Meta"),
        attachment: field.file("Attachment"),
        photo: field.image("Photo"),
        partner_id: field.manyToOne("contacts.partner", "Partner", { onDelete: "restrict" }),
        lines: field.oneToMany("sales.sales_order_line", "Lines", {
          inverseFieldApiName: "order_id",
        }),
        tags: field.manyToMany("sales.tag", "Tags"),
        partner_email: field.related("Partner Email", { path: "partner_id.email" }),
      },
      hooks: {
        beforeCreate: () => {
          const total = 10 + 20;
          return { total };
        },
      },
      actions: {
        confirm: action({
          name: "confirm",
          label: "Confirm",
          variant: "default",
          handler: async () => {
            return { ok: true };
          },
        }),
      },
    });

    type OrderRecord = InferModelFields<typeof orderModel.fields>;
    const sampleTypeCheck: Pick<OrderRecord, "title" | "qty" | "active"> = {
      title: "Test",
      qty: 2,
      active: true,
    };
    expect(sampleTypeCheck.qty).toBe(2);

    const app = defineApp({
      apiName: "demo_sales",
      label: "Demo Sales",
      version: "2.4.0",
      exportedAt: "2026-12-25T00:00:00.000Z",
      icon: "ShoppingCart",
      color: "#2563eb",
      dependencies: ["contacts"],
      models: [orderModel],
    });

    const pkg = compileAppDefinition(app);
    expect(pkg.formatVersion).toBe(2);
    expect(pkg.manifest.apiName).toBe("demo_sales");
    expect(pkg.manifest.dependencies).toEqual([{ appApiName: "contacts", modelApiNames: [] }]);
    expect(pkg.manifest.iconConfig).toEqual({
      kind: "preset",
      icon: "ShoppingCart",
      color: "#ffffff",
      bgColor: "#2563eb",
      pinned: true,
    });
    expect(pkg.models).toHaveLength(1);
    expect(pkg.models[0]?.fields).toHaveLength(19);
    expect(pkg.sequences).toHaveLength(1);
    expect(pkg.sequences[0]).toMatchObject({
      name: "sales_order_order_number_seq",
      prefix: "SO-{YYYY}-",
      padding: 4,
      resetPeriod: "yearly",
    });
    expect(pkg.scripts).toHaveLength(2);
    expect(pkg.scripts.find((s) => s.trigger === "before_create")?.sourceTs).toContain(
      "const total = 10 + 20;",
    );
    expect(pkg.actions).toHaveLength(1);
    expect(pkg.actions[0]?.scriptName).toBe("sales_order_confirm");
  });

  it("compiles extendModel into modelExtensions with formLayoutPatches", () => {
    const ext = extendModel("contacts.partner", {
      fields: {
        credit_limit: field.currency("Credit Limit"),
        vip_code: field.string("VIP Code", {
          sequence: { format: "VIP-{#####}", resetPeriod: "none" },
        }),
      },
      hooks: {
        afterUpdate: () => {
          return { synced: true };
        },
      },
      actions: {
        sync_credit: action({
          name: "sync_credit",
          label: "Sync Credit",
          handler: () => ({ ok: true }),
        }),
      },
      scripts: [
        script({
          name: "partner_credit_lib",
          label: "Partner Credit Lib",
          trigger: "library",
          sourceTs: "export const LIMIT = 100;",
        }),
      ],
      formLayoutPatches: [
        { op: "insert_after", target: "email", field: "credit_limit" },
        {
          op: "append_section",
          section: { id: "billing", title: "Billing", fields: ["vip_code"] },
        },
        { op: "hide_field", field: "fax" },
      ],
    });

    const app = defineApp({
      apiName: "credit_ext",
      label: "Credit Extension",
      version: "1.0.0",
      exportedAt: "2026-12-25T00:00:00.000Z",
      extensions: [ext],
    });

    const pkg = compileAppDefinition(app);
    expect(pkg.modelExtensions).toHaveLength(1);
    const compiled = pkg.modelExtensions?.[0];
    expect(compiled?.targetAppApiName).toBe("contacts");
    expect(compiled?.targetModelApiName).toBe("partner");
    expect(compiled?.fields?.map((f) => f.apiName)).toEqual(["credit_limit", "vip_code"]);
    expect(compiled?.scripts).toHaveLength(3);
    expect(compiled?.actions).toHaveLength(1);
    expect(compiled?.formLayoutPatches).toHaveLength(3);
    expect(pkg.sequences[0]?.name).toBe("partner_vip_code_seq");
    expect(pkg.sequences[0]?.padding).toBe(5);
  });

  it("extracts expression arrow and regular function bodies", () => {
    expect(extractHandlerBody(() => 42)).toBe("return 42;");
    function named(): string {
      return "hello";
    }
    expect(extractHandlerBody(named)).toBe('return "hello";');
  });

  it("throws on invalid extendModel target", () => {
    expect(() => extendModel("invalid_target", {})).toThrow(/Invalid extendModel target/);
  });

  it("throws on syntax errors in scripts", () => {
    const app = defineApp({
      apiName: "broken_app",
      label: "Broken App",
      version: "1.0.0",
      scripts: [
        script({
          name: "bad_script",
          trigger: "library",
          sourceTs: "function ( { broken !!!",
        }),
      ],
    });

    expect(() => compileAppDefinition(app)).toThrow(/Syntax error in script "bad_script"/);
  });

  it("decompiles a SmappPackage into deterministic modular TypeScript files", () => {
    const app = defineApp({
      apiName: "roundtrip",
      label: "Roundtrip",
      version: "2.4.0",
      sdkVersion: "2.0",
      exportedAt: "2026-12-25T00:00:00.000Z",
      models: [
        defineModel("item", {
          label: "Item",
          fields: {
            name: field.string("Name", { required: true }),
          },
        }),
      ],
      extensions: [
        extendModel("contacts.partner", {
          fields: { tier: field.string("Tier") },
          formLayoutPatches: [{ op: "insert_after", target: "name", field: "tier" }],
        }),
      ],
      scripts: [
        script({
          name: "hello_world",
          label: "Hello World",
          trigger: "library",
          sourceTs: "const msg = `hi ${1 + 1}`;",
        }),
      ],
    });

    const pkg = compileAppDefinition(app);
    const files = decompileSmappToTs(pkg);

    expect(Object.keys(files).sort()).toEqual([
      "app.ts",
      "extensions.ts",
      "models/item.ts",
      "scripts.ts",
    ]);
    expect(files["app.ts"]).toContain('from "@silvermoon/sdk"');
    expect(files["models/item.ts"]).toContain('defineModel("item"');
    expect(files["extensions.ts"]).toContain('extendModel("contacts.partner"');
    expect(files["scripts.ts"]).toContain("\\${1 + 1}");
  });
});
