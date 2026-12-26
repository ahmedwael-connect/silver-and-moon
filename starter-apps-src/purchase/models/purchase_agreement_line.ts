import { defineModel, field } from "@silvermoon/sdk";

export const purchaseAgreementLineModel = defineModel("purchase_agreement_line", {
  label: "Purchase Agreement Lines",
  scope: "company",
  fields: {
    agreement_id: field.raw("many_to_one", {
      label: "Agreement",
      required: true,
      relation: {
        targetAppApiName: "purchase",
        targetModelApiName: "purchase_agreement",
        onDelete: "cascade",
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
    uom_id: field.raw("many_to_one", {
      label: "Unit of Measure",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "uom",
        onDelete: "set_null",
      },
    }),
    qty_target: field.raw("decimal", {
      label: "Target Quantity",
      required: true,
      config: {
        defaultValue: "1.0000",
        precision: 12,
        scale: 4,
      },
    }),
    qty_ordered: field.raw("decimal", {
      label: "Ordered Quantity",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    unit_price: field.raw("decimal", {
      label: "Unit Price",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 14,
        scale: 4,
      },
    }),
  },
  settings: {
    displayFieldApiName: "product_id",
    defaultColumnApiNames: [
      "agreement_id",
      "product_id",
      "variant_id",
      "uom_id",
      "qty_target",
      "qty_ordered",
      "unit_price",
    ],
    softDelete: true,
  },
});
