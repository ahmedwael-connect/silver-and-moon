import { defineModel, field } from "@silvermoon/sdk";

export const mrpBomByproductModel = defineModel("mrp_bom_byproduct", {
  label: "BoM By-products",
  scope: "company",
  fields: {
    bom_id: field.raw("many_to_one", {
      label: "Bill of Materials",
      required: true,
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_bom",
        onDelete: "cascade",
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "By-product",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "restrict",
      },
    }),
    product_qty: field.raw("decimal", {
      label: "Quantity",
      required: true,
      config: {
        defaultValue: "1.0000",
        precision: 12,
        scale: 4,
      },
    }),
    uom_id: field.raw("many_to_one", {
      label: "Unit of Measure",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "uom",
        onDelete: "set_null",
      },
    }),
    cost_share_pct: field.raw("decimal", {
      label: "Cost Share (%)",
      config: {
        defaultValue: "0.00",
        precision: 5,
        scale: 2,
      },
    }),
  },
  settings: {
    displayFieldApiName: "product_id",
    defaultColumnApiNames: ["product_id", "product_qty", "uom_id", "cost_share_pct"],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_mrp_bom_byproduct_bom",
      fieldApiNames: ["bom_id"],
      isUnique: false,
    },
  ],
});
