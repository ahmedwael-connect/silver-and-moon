import { defineModel, field } from "@silvermoon/sdk";

export const taxGroupModel = defineModel("tax_group", {
  label: "Tax Groups",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Group Name",
      required: true,
      unique: true,
    }),
    country_code: field.raw("text", {
      label: "Country Code",
      config: {
        defaultValue: "EG",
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
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "country_code", "sequence"],
    softDelete: true,
  },
});
