import { defineModel, field } from "@silvermoon/sdk";

export const contactTitleModel = defineModel("contact_title", {
  label: "Contact Titles",
  scope: "shared",
  fields: {
    name: field.raw("text", {
      label: "Title",
      required: true,
      unique: true,
    }),
    shortcut: field.raw("text", {
      label: "Abbreviation",
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "shortcut"],
    softDelete: true,
  },
});
