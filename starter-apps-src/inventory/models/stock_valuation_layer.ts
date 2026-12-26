import { defineModel, field } from "@silvermoon/sdk";

export const stockValuationLayerModel = defineModel("stock_valuation_layer", {
  label: "Valuation Layers",
  scope: "company",
  fields: {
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
    move_id: field.raw("many_to_one", {
      label: "Stock Move",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_move",
        onDelete: "set_null",
      },
    }),
    picking_id: field.raw("many_to_one", {
      label: "Transfer",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_picking",
        onDelete: "set_null",
      },
    }),
    valuation_method: field.raw("select", {
      label: "Valuation Method",
      required: true,
      config: {
        defaultValue: "avco",
        options: [
          { color: "default", label: "Standard Price", value: "standard" },
          { color: "info", label: "Average Cost (AVCO)", value: "avco" },
          { color: "success", label: "First In First Out (FIFO)", value: "fifo" },
        ],
        widget: "badge",
      },
    }),
    quantity: field.raw("decimal", {
      label: "Quantity",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    remaining_qty: field.raw("decimal", {
      label: "Remaining Qty",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    unit_cost: field.raw("decimal", {
      label: "Unit Cost",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 14,
        scale: 4,
      },
    }),
    value: field.raw("decimal", {
      label: "Total Value",
      required: true,
      config: {
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
      },
    }),
    remaining_value: field.raw("decimal", {
      label: "Remaining Value",
      config: {
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
      },
    }),
    journal_entry_id: field.raw("many_to_one", {
      label: "Journal Entry",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "journal_entry",
        onDelete: "set_null",
      },
    }),
    valuation_date: field.raw("date", {
      label: "Valuation Date",
      required: true,
    }),
    description: field.raw("text", {
      label: "Description",
    }),
  },
  settings: {
    displayFieldApiName: "description",
    defaultColumnApiNames: [
      "valuation_date",
      "product_id",
      "valuation_method",
      "quantity",
      "remaining_qty",
      "unit_cost",
      "value",
      "remaining_value",
    ],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_svl_prod_date",
      fieldApiNames: ["product_id", "valuation_date"],
      isUnique: false,
    },
  ],
});
