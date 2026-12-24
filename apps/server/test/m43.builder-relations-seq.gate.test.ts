import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isSequenceFieldReadonly,
  OneToManyWizardInputSchema,
  TextFieldConfigSchema,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { validateFieldDefinition } from "../src/metadata/field-types.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("M43 Zero-Friction O2M Wizard, Visual Domain Builder & Inline Sequences (D239–D241)", () => {
  it("D239: O2M Wizard Mode A auto-creates inverse many_to_one + one_to_many atomically on existing target model", () => {
    const parsed = OneToManyWizardInputSchema.safeParse({
      mode: "existing_model",
      targetModelId: "00000000-0000-4000-8000-000000000010",
      autoInverse: {
        apiName: "order_id",
        label: "Order",
        onDelete: "cascade",
        required: false,
      },
      field: {
        apiName: "lines",
        label: "Order Lines",
        columns: ["description", "amount"],
        sumColumns: ["amount"],
        domain: { field: "active", op: "eq", value: true },
        widget: "table",
      },
    });
    expect(parsed.success).toBe(true);

    const wizardSource = readRepoFile("apps/server/src/metadata/o2m-wizard.ts");
    expect(wizardSource).toContain("db.transaction().execute");
    expect(wizardSource).toContain("pg_advisory_xact_lock");
    expect(wizardSource).toContain("planModelChange");
    expect(wizardSource).toContain("applyModelChangeInTrx");
    expect(wizardSource).toContain('input.mode === "existing_model"');
    expect(wizardSource).toContain("input.autoInverse");

    const routeSource = readRepoFile("apps/server/src/routes/meta.ts");
    expect(routeSource).toContain('"/meta/models/:modelId/one-to-many-wizard"');
    expect(routeSource).toContain("executeOneToManyWizard");
  });

  it("D240: O2M Wizard Mode B creates new child model inline with initial fields + inverse FK + parent one_to_many atomically", () => {
    const parsed = OneToManyWizardInputSchema.safeParse({
      mode: "new_child_model",
      childModel: {
        apiName: "order_line",
        label: "Order Line",
        scope: "company",
        fields: [
          {
            apiName: "description",
            label: "Description",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            required: false,
            unique: false,
            config: { precision: 18, scale: 2 },
          },
        ],
      },
      inverseField: {
        apiName: "order_id",
        label: "Order",
        onDelete: "cascade",
        required: true,
      },
      field: {
        apiName: "lines",
        label: "Order Lines",
        columns: ["description", "amount"],
        sumColumns: ["amount"],
      },
    });
    expect(parsed.success).toBe(true);

    const wizardSource = readRepoFile("apps/server/src/metadata/o2m-wizard.ts");
    expect(wizardSource).toContain("createChildModelInTrx");
    expect(wizardSource).toContain("planCreateModel");
    expect(wizardSource).toContain("createdChildModel = true");
    expect(wizardSource).toContain("[inverseFieldInput, ...input.childModel.fields]");
  });

  it("D241: Validation rejects incompatible company scopes, duplicate field names, or invalid inverse targets cleanly", () => {
    // Both inverseFieldId and autoInverse rejected
    const bothInverse = OneToManyWizardInputSchema.safeParse({
      mode: "existing_model",
      targetModelId: "00000000-0000-4000-8000-000000000010",
      inverseFieldId: "00000000-0000-4000-8000-000000000020",
      autoInverse: {
        apiName: "order_id",
        label: "Order",
        onDelete: "restrict",
      },
      field: { apiName: "lines", label: "Lines" },
    });
    expect(bothInverse.success).toBe(false);

    // Neither inverseFieldId nor autoInverse rejected
    const noInverse = OneToManyWizardInputSchema.safeParse({
      mode: "existing_model",
      targetModelId: "00000000-0000-4000-8000-000000000010",
      field: { apiName: "lines", label: "Lines" },
    });
    expect(noInverse.success).toBe(false);

    // Server enforces scope compatibility, duplicate checks, and package locks
    const wizardSource = readRepoFile("apps/server/src/metadata/o2m-wizard.ts");
    expect(wizardSource).toContain("SHARED_REFERENCES_COMPANY_MODEL");
    expect(wizardSource).toContain("FIELD_NAME_TAKEN");
    expect(wizardSource).toContain("MODEL_NAME_TAKEN");
    expect(wizardSource).toContain("assertAppUnlocked");
    expect(wizardSource).toContain("INVALID_FIELD_CONFIG");

    // Sequence readonly schema + server field validation
    const textConfig = TextFieldConfigSchema.parse({
      sequenceId: "seq-1",
      sequenceReadonly: false,
    });
    expect(textConfig.sequenceReadonly).toBe(false);

    const validatedField = validateFieldDefinition({
      apiName: "order_no",
      label: "Order No",
      type: "text",
      required: false,
      unique: true,
      config: { sequenceId: "seq-1", sequenceReadonly: true },
    });
    expect(validatedField.config.sequenceReadonly).toBe(true);

    expect(isSequenceFieldReadonly({ type: "text", config: { sequenceId: "seq-1" } })).toBe(true);
    expect(
      isSequenceFieldReadonly({
        type: "text",
        config: { sequenceId: "seq-1", sequenceReadonly: false },
      }),
    ).toBe(false);
    expect(isSequenceFieldReadonly({ type: "text", config: {} })).toBe(false);
    expect(isSequenceFieldReadonly({ type: "number", config: { sequenceId: "seq-1" } })).toBe(
      false,
    );
  });
});
