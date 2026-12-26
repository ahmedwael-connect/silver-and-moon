import { defineModel, field } from "@silvermoon/sdk";

export const mrpBomModel = defineModel("mrp_bom", {
  label: "Bills of Materials",
  scope: "company",
  fields: {
    code: field.raw("text", {
      label: "Reference",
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
    bom_type: field.raw("select", {
      label: "BoM Type",
      required: true,
      config: {
        defaultValue: "normal",
        options: [
          { color: "info", label: "Manufacture this product", value: "normal" },
          { color: "secondary", label: "Kit (Phantom)", value: "phantom_kit" },
        ],
        widget: "select",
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
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    line_ids: field.raw("one_to_many", {
      label: "Components",
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_bom_line",
        inverseFieldApiName: "bom_id",
      },
    }),
    byproduct_ids: field.raw("one_to_many", {
      label: "By-products",
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_bom_byproduct",
        inverseFieldApiName: "bom_id",
      },
    }),
    operation_ids: field.raw("one_to_many", {
      label: "Operations",
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_routing_operation",
        inverseFieldApiName: "bom_id",
      },
    }),
  },
  settings: {
    displayFieldApiName: "code",
    displayTemplate: "{code} ({bom_type})",
    defaultColumnApiNames: ["code", "product_id", "bom_type", "product_qty", "uom_id", "is_active"],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_mrp_bom_product_active",
      fieldApiNames: ["product_id", "is_active"],
      isUnique: false,
    },
  ],
});
