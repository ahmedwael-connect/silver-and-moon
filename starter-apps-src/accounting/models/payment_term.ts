import { defineModel, field } from "@silvermoon/sdk";

export const paymentTermModel = defineModel("payment_term", {
  label: "Payment Terms",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Payment Term",
      required: true,
      unique: true,
    }),
    note: field.raw("text", {
      label: "Description on Invoice",
    }),
    active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    lines: field.raw("one_to_many", {
      label: "Term Lines",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "payment_term_line",
        onDelete: "cascade",
        inverseFieldApiName: "payment_term_id",
        columns: ["value_type", "value_amount", "nb_days"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "note", "active"],
    softDelete: true,
  },
});
