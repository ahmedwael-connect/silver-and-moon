import { defineModel, field } from "@silvermoon/sdk";

export const stockScrapModel = defineModel("stock_scrap", {
  label: "Scrap Orders",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Reference",
      config: {
        sequenceName: "stock_scrap_seq",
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
    lot_id: field.raw("many_to_one", {
      label: "Lot / Serial Number",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_lot",
        onDelete: "set_null",
      },
    }),
    src_location_id: field.raw("many_to_one", {
      label: "Source Location",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "restrict",
      },
    }),
    scrap_location_id: field.raw("many_to_one", {
      label: "Scrap Location",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "restrict",
      },
    }),
    quantity: field.raw("decimal", {
      label: "Quantity",
      required: true,
      config: {
        defaultValue: "1.0000",
        precision: 12,
        scale: 4,
      },
    }),
    scrap_date: field.raw("date", {
      label: "Scrap Date",
      required: true,
    }),
    reason: field.raw("text", {
      label: "Reason",
    }),
    picking_id: field.raw("many_to_one", {
      label: "Transfer",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_picking",
        onDelete: "set_null",
      },
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "draft",
        options: [
          { color: "default", label: "Draft", value: "draft" },
          { color: "success", label: "Done", value: "done" },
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
      "src_location_id",
      "scrap_location_id",
      "quantity",
      "scrap_date",
      "status",
    ],
    softDelete: true,
  },
});
