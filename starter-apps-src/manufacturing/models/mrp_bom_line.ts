import { defineModel, field } from "@silvermoon/sdk";

export const mrpBomLineModel = defineModel("mrp_bom_line", {
  label: "BoM Components",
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
      label: "Component",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "restrict",
      },
    }),
    variant_id: field.raw("many_to_one", {
      label: "Component Variant",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_variant",
        onDelete: "set_null",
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
    operation_id: field.raw("many_to_one", {
      label: "Consumed in Operation",
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_routing_operation",
        onDelete: "set_null",
      },
    }),
    sequence: field.raw("number", {
      label: "Sequence",
      config: {
        defaultValue: 10,
      },
    }),
  },
  settings: {
    displayFieldApiName: "product_id",
    defaultColumnApiNames: ["sequence", "product_id", "product_qty", "uom_id", "operation_id"],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_mrp_bom_line_bom_seq",
      fieldApiNames: ["bom_id", "sequence"],
      isUnique: false,
    },
  ],
});
