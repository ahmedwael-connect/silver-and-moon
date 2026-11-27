import type { CatalogField, CatalogWizard, UiEffect } from "@erp/shared";
import { describe, expect, it, vi } from "vitest";
import { executeUiEffects } from "@/features/actions/effect-runner";
import {
  wizardInitialValuesToFormValues,
  wizardToSyntheticModel,
} from "@/features/actions/WizardModal";
import { mergeFieldChangeValues, shouldTriggerFieldChange } from "@/features/records/field-change";

describe("M6b Wizards & Field Change Web Unit Tests (V51–V52)", () => {
  it("V51: shouldTriggerFieldChange and mergeFieldChangeValues handle wildcards, watched lists, and dirty updates", () => {
    expect(shouldTriggerFieldChange(undefined, "qty")).toBe(false);
    expect(shouldTriggerFieldChange([], "qty")).toBe(false);
    expect(shouldTriggerFieldChange(["*"], "qty")).toBe(true);
    expect(shouldTriggerFieldChange(["qty", "unit_price"], "qty")).toBe(true);
    expect(shouldTriggerFieldChange(["qty", "unit_price"], "notes")).toBe(false);

    const fields: CatalogField[] = [
      {
        apiName: "qty",
        label: "Qty",
        type: "number",
        required: true,
        unique: false,
        position: 0,
        config: {},
      },
      {
        apiName: "total",
        label: "Total",
        type: "decimal",
        required: false,
        unique: false,
        position: 1,
        config: { precision: 12, scale: 2 },
      },
      {
        apiName: "is_taxable",
        label: "Taxable",
        type: "boolean",
        required: false,
        unique: false,
        position: 2,
        config: {},
      },
    ];

    const setValue = vi.fn();
    const updated = mergeFieldChangeValues(
      fields,
      { qty: 2, total: "250.00", is_taxable: true, unknown_col: "ignored" },
      { qty: "2", total: "100.00", is_taxable: "" },
      setValue,
    );

    expect(updated).toEqual(["total", "is_taxable"]);
    expect(setValue).toHaveBeenCalledTimes(2);
    expect(setValue).toHaveBeenCalledWith("total", "250.00", { shouldDirty: true });
    expect(setValue).toHaveBeenCalledWith("is_taxable", "true", { shouldDirty: true });
  });

  it("V52: executeUiEffects dispatches openWizard and WizardModal helpers build synthetic model and initial values", async () => {
    const onOpenWizard = vi.fn();
    const effects: UiEffect[] = [
      {
        type: "openWizard",
        wizard: "apply_discount",
        initialValues: { discount: "15.00", reason: "VIP" },
      },
    ];

    await executeUiEffects(effects, {
      navigate: vi.fn(),
      toast: vi.fn(),
      onOpenWizard,
    });

    expect(onOpenWizard).toHaveBeenCalledWith("apply_discount", {
      discount: "15.00",
      reason: "VIP",
    });

    const wizard: CatalogWizard = {
      name: "apply_discount",
      title: "Apply Discount",
      description: "Enter discount details",
      submitLabel: "Apply",
      fields: [
        {
          apiName: "discount",
          label: "Discount",
          type: "decimal",
          required: true,
          config: { precision: 10, scale: 2 },
        },
        {
          apiName: "reason",
          label: "Reason",
          type: "text",
          required: true,
          config: {},
        },
      ],
    };

    const synthetic = wizardToSyntheticModel(wizard);
    expect(synthetic.apiName).toBe("apply_discount");
    expect(synthetic.label).toBe("Apply Discount");
    expect(synthetic.fields).toHaveLength(2);
    expect(synthetic.fields[0]?.apiName).toBe("discount");

    const formValues = wizardInitialValuesToFormValues(synthetic, {
      discount: "15.00",
    });
    expect(formValues).toEqual({
      discount: "15.00",
      reason: "",
    });
  });
});
