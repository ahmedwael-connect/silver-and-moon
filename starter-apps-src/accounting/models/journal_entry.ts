import { defineModel, field } from "@silvermoon/sdk";

export const journalEntryModel = defineModel("journal_entry", {
  label: "Journal Entries",
  scope: "company",
  fields: {
    entry_number: field.raw("text", {
      label: "Entry Number",
      config: {
        sequenceName: "journal_entry_seq",
        sequenceReadonly: true,
      },
    }),
    entry_date: field.raw("date", {
      label: "Entry Date",
      required: true,
    }),
    reference: field.raw("text", {
      label: "Reference",
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        options: [
          {
            color: "default",
            label: "Draft",
            value: "draft",
          },
          {
            color: "success",
            label: "Posted",
            value: "posted",
          },
          {
            color: "warning",
            label: "Reversed",
            value: "reversed",
          },
        ],
        widget: "badge",
      },
    }),
    total_debit: field.raw("decimal", {
      label: "Total Debit",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
      },
    }),
    total_credit: field.raw("decimal", {
      label: "Total Credit",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
      },
    }),
    notes: field.raw("text", {
      label: "Notes",
    }),
    supporting_doc: field.raw("file", {
      label: "Supporting Document",
    }),
  },
  settings: {
    displayFieldApiName: "entry_number",
    displayTemplate: "{entry_number} ({entry_date})",
    defaultColumnApiNames: [
      "entry_number",
      "entry_date",
      "reference",
      "status",
      "total_debit",
      "total_credit",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "accounting",
        modelApiName: "journal_line",
        filterFieldApiName: "entry_id",
        label: "Lines",
        icon: "list",
        position: 1,
      },
    ],
  },
});
