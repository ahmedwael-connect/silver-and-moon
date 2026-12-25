import { extendModel, field } from "@silvermoon/sdk";

export const posProductExtension = extendModel("sales.product", {
  fields: {
    barcode: field.raw("text", {
      label: "Barcode",
      config: {
        placeholder: "EAN-13 / UPC",
      },
    }),
    available_in_pos: field.raw("boolean", {
      label: "Available in POS",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  formLayoutPatches: [
    {
      op: "append_section",
      section: {
        id: "pos_settings",
        title: "Point of Sale",
        fields: ["barcode", "available_in_pos"],
      },
    },
  ],
});
