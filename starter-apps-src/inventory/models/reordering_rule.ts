import { defineModel, field } from "@silvermoon/sdk";

export const reorderingRuleModel = defineModel("reordering_rule", {
  label: "Reordering Rules",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Rule Name",
      required: true,
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "restrict",
      },
    }),
    variant_id: field.raw("many_to_one", {
      label: "Product Variant",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_variant",
        onDelete: "set_null",
      },
    }),
    warehouse_id: field.raw("many_to_one", {
      label: "Warehouse",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "warehouse",
        onDelete: "restrict",
      },
    }),
    location_id: field.raw("many_to_one", {
      label: "Location",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "restrict",
      },
    }),
    min_qty: field.raw("decimal", {
      label: "Min Quantity",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    max_qty: field.raw("decimal", {
      label: "Max Quantity",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    qty_multiple: field.raw("decimal", {
      label: "Quantity Multiple",
      config: {
        defaultValue: "1.0000",
        precision: 12,
        scale: 4,
      },
    }),
    trigger: field.raw("select", {
      label: "Trigger",
      required: true,
      config: {
        defaultValue: "auto",
        options: [
          { color: "success", label: "Auto", value: "auto" },
          { color: "info", label: "Manual", value: "manual" },
        ],
        widget: "pills",
      },
    }),
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: [
      "name",
      "product_id",
      "warehouse_id",
      "location_id",
      "min_qty",
      "max_qty",
      "qty_multiple",
      "trigger",
      "is_active",
    ],
    softDelete: true,
  },
});
