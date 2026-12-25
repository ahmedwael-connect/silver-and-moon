import { defineModel, field } from "@silvermoon/sdk";

export const journalLineModel = defineModel("journal_line", {
  label: "Journal Lines",
  scope: "company",
  fields: {
    entry_id: field.raw("many_to_one", {
      label: "Journal Entry",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "journal_entry",
        onDelete: "restrict",
      },
    }),
    account_id: field.raw("many_to_one", {
      label: "GL Account",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "restrict",
      },
    }),
    description: field.raw("text", {
      label: "Description",
    }),
    debit: field.raw("decimal", {
      label: "Debit",
      required: true,
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
      },
    }),
    credit: field.raw("decimal", {
      label: "Credit",
      required: true,
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
      },
    }),
  },
  settings: {
    displayFieldApiName: "description",
    defaultColumnApiNames: ["entry_id", "account_id", "description", "debit", "credit"],
    softDelete: true,
  },
});
