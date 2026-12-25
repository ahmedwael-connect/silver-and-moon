import { defineModel, field } from "@silvermoon/sdk";

export const stockLevelModel = defineModel("stock_level", {
  label: "Stock Levels",
  scope: "company",
  fields: {
    product_id: field.raw("many_to_one", {
      label: "Product",
      required: true,
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "product",
        onDelete: "restrict",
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
    qty_on_hand: field.raw("number", {
      label: "Qty on Hand",
      required: true,
      config: {
        defaultValue: 0,
      },
    }),
    reorder_level: field.raw("number", {
      label: "Reorder Level",
      required: true,
      config: {
        defaultValue: 5,
      },
    }),
  },
  settings: {
    displayFieldApiName: "product_id",
    defaultColumnApiNames: ["product_id", "warehouse_id", "qty_on_hand", "reorder_level"],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_stock_level_prod_wh",
      fieldApiNames: ["product_id", "warehouse_id"],
      isUnique: false,
    },
  ],
});
