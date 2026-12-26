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
    journal_id: field.raw("many_to_one", {
      label: "Journal",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "journal",
        onDelete: "set_null",
      },
    }),
    entry_type: field.raw("select", {
      label: "Entry Type",
      config: {
        defaultValue: "entry",
        options: [
          { color: "default", label: "Journal Entry", value: "entry" },
          { color: "success", label: "Customer Invoice", value: "out_invoice" },
          { color: "warning", label: "Customer Credit Note", value: "out_refund" },
          { color: "info", label: "Vendor Bill", value: "in_invoice" },
          { color: "destructive", label: "Vendor Credit Note", value: "in_refund" },
        ],
        widget: "badge",
      },
    }),
    fiscal_position_id: field.raw("many_to_one", {
      label: "Fiscal Position",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "fiscal_position",
        onDelete: "set_null",
      },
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
