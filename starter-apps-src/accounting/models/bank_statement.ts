import { defineModel, field } from "@silvermoon/sdk";

export const bankStatementModel = defineModel("bank_statement", {
  label: "Bank Statements",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Statement Reference",
      required: true,
    }),
    journal_id: field.raw("many_to_one", {
      label: "Journal",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "journal",
        onDelete: "restrict",
      },
    }),
    date: field.raw("date", {
      label: "Statement Date",
      required: true,
    }),
    balance_start: field.raw("decimal", {
      label: "Starting Balance",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
    balance_end_real: field.raw("decimal", {
      label: "Ending Balance",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
    state: field.raw("select", {
      label: "Status",
      config: {
        defaultValue: "open",
        options: [
          {
            color: "warning",
            label: "Open",
            value: "open",
          },
          {
            color: "success",
            label: "Posted",
            value: "posted",
          },
        ],
        widget: "badge",
      },
    }),
    lines: field.raw("one_to_many", {
      label: "Statement Lines",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "bank_statement_line",
        onDelete: "cascade",
        inverseFieldApiName: "statement_id",
        columns: ["date", "payment_ref", "partner_id", "amount", "is_reconciled"],
        sumColumns: ["amount"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: [
      "name",
      "journal_id",
      "date",
      "balance_start",
      "balance_end_real",
      "state",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "accounting",
        modelApiName: "bank_statement_line",
        filterFieldApiName: "statement_id",
        label: "Lines",
        icon: "list",
        accent: "emerald",
        position: 1,
      },
    ],
  },
});
