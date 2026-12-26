import { defineModel, field } from "@silvermoon/sdk";

export const partnerTagModel = defineModel("partner_tag", {
  label: "Partner Tags",
  scope: "shared",
  fields: {
    name: field.raw("text", {
      label: "Tag Name",
      required: true,
      unique: true,
    }),
    color: field.raw("select", {
      label: "Color",
      config: {
        defaultValue: "info",
        options: [
          {
            color: "info",
            label: "Info",
            value: "info",
          },
          {
            color: "success",
            label: "Success",
            value: "success",
          },
          {
            color: "warning",
            label: "Warning",
            value: "warning",
          },
          {
            color: "destructive",
            label: "Destructive",
            value: "destructive",
          },
          {
            color: "secondary",
            label: "Secondary",
            value: "secondary",
          },
          {
            color: "default",
            label: "Default",
            value: "default",
          },
        ],
        widget: "badge",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "color"],
    softDelete: true,
  },
});
