import { defineModel, field } from "@silvermoon/sdk";

export const warehouseModel = defineModel("warehouse", {
  label: "Warehouses",
  scope: "company",
  fields: {
    code: field.raw("text", {
      label: "Warehouse Code",
      required: true,
      unique: true,
    }),
    name: field.raw("text", {
      label: "Warehouse Name",
      required: true,
    }),
    city: field.raw("text", {
      label: "City",
    }),
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    photo: field.raw("image", {
      label: "Warehouse Photo",
      config: {
        shape: "square",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{code} — {name}",
    defaultColumnApiNames: ["code", "name", "city", "is_active"],
    softDelete: true,
    statButtons: [
      {
        appApiName: "inventory",
        modelApiName: "stock_level",
        filterFieldApiName: "warehouse_id",
        label: "Stock Levels",
        icon: "boxes",
        position: 1,
      },
      {
        appApiName: "inventory",
        modelApiName: "stock_move",
        filterFieldApiName: "warehouse_id",
        label: "Moves",
        icon: "arrow-left-right",
        position: 2,
      },
    ],
  },
});
