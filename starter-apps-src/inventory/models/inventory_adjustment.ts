import { defineModel, field } from "@silvermoon/sdk";

export const inventoryAdjustmentModel = defineModel("inventory_adjustment", {
  label: "Inventory Adjustments",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Reference",
      config: {
        sequenceName: "stock_adj_seq",
        sequenceReadonly: true,
      },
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
    location_id: field.raw("many_to_one", {
      label: "Location",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "restrict",
      },
    }),
    lot_id: field.raw("many_to_one", {
      label: "Lot / Serial Number",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_lot",
        onDelete: "set_null",
      },
    }),
    theoretical_qty: field.raw("decimal", {
      label: "Theoretical Qty",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    counted_qty: field.raw("decimal", {
      label: "Counted Qty",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    difference_qty: field.raw("decimal", {
      label: "Difference",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
        formula: "round(counted_qty - theoretical_qty, 4)",
      },
    }),
    adjustment_date: field.raw("date", {
      label: "Adjustment Date",
      required: true,
    }),
    reason: field.raw("text", {
      label: "Reason",
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "draft",
        options: [
          { color: "default", label: "Draft", value: "draft" },
          { color: "success", label: "Applied", value: "applied" },
          { color: "destructive", label: "Cancelled", value: "cancelled" },
        ],
        widget: "badge",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name}",
    defaultColumnApiNames: [
      "name",
      "product_id",
      "location_id",
      "theoretical_qty",
      "counted_qty",
      "difference_qty",
      "adjustment_date",
      "status",
    ],
    softDelete: true,
  },
});
