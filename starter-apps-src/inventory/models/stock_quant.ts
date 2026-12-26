import { defineModel, field } from "@silvermoon/sdk";

export const stockQuantModel = defineModel("stock_quant", {
  label: "On-Hand Stock",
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
    quantity: field.raw("decimal", {
      label: "On Hand Quantity",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    reserved_quantity: field.raw("decimal", {
      label: "Reserved Quantity",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    available_quantity: field.raw("decimal", {
      label: "Available Quantity",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
        formula: "round(quantity - reserved_quantity, 4)",
      },
    }),
    unit_cost: field.raw("decimal", {
      label: "Unit Cost",
      config: {
        defaultValue: "0.0000",
        precision: 14,
        scale: 4,
      },
    }),
    inventory_value: field.raw("decimal", {
      label: "Inventory Value",
      config: {
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        formula: "round(quantity * unit_cost, 2)",
      },
    }),
  },
  settings: {
    displayFieldApiName: "product_id",
    defaultColumnApiNames: [
      "product_id",
      "location_id",
      "lot_id",
      "quantity",
      "reserved_quantity",
      "available_quantity",
      "unit_cost",
      "inventory_value",
    ],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_stock_quant_prod_loc",
      fieldApiNames: ["product_id", "location_id"],
      isUnique: false,
    },
  ],
});
