import { defineModel, field } from "@silvermoon/sdk";

export const stockLotModel = defineModel("stock_lot", {
  label: "Lots / Serial Numbers",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Lot / Serial Number",
      required: true,
      unique: true,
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
    tracking_type: field.raw("select", {
      label: "Tracking Type",
      required: true,
      config: {
        defaultValue: "lot",
        options: [
          { color: "info", label: "By Lot", value: "lot" },
          { color: "warning", label: "By Unique Serial", value: "serial" },
        ],
        widget: "pills",
      },
    }),
    expiration_date: field.raw("date", {
      label: "Expiration Date",
    }),
    removal_date: field.raw("date", {
      label: "Removal Date",
    }),
    note: field.raw("text", {
      label: "Notes",
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name}",
    defaultColumnApiNames: [
      "name",
      "product_id",
      "tracking_type",
      "expiration_date",
      "removal_date",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "inventory",
        modelApiName: "stock_quant",
        filterFieldApiName: "lot_id",
        label: "On Hand",
        icon: "boxes",
        position: 1,
      },
    ],
  },
});
