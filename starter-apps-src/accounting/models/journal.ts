import { defineModel, field } from "@silvermoon/sdk";

export const journalModel = defineModel("journal", {
  label: "Journals",
  scope: "company",
  fields: {
    code: field.raw("text", {
      label: "Code",
      required: true,
      unique: true,
    }),
    name: field.raw("text", {
      label: "Journal Name",
      required: true,
    }),
    journal_type: field.raw("select", {
      label: "Journal Type",
      required: true,
      config: {
        options: [
          {
            color: "success",
            label: "Sales",
            value: "sales",
          },
          {
            color: "warning",
            label: "Purchase",
            value: "purchase",
          },
          {
            color: "info",
            label: "Bank",
            value: "bank",
          },
          {
            color: "secondary",
            label: "Cash",
            value: "cash",
          },
          {
            color: "default",
            label: "Miscellaneous",
            value: "misc",
          },
        ],
        widget: "badge",
      },
    }),
    default_account_id: field.raw("many_to_one", {
      label: "Default Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    suspense_account_id: field.raw("many_to_one", {
      label: "Suspense Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    sequence_prefix: field.raw("text", {
      label: "Sequence Prefix",
    }),
    currency_code: field.raw("text", {
      label: "Currency Code",
      config: {
        defaultValue: "EGP",
      },
    }),
    active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{code} — {name}",
    defaultColumnApiNames: [
      "code",
      "name",
      "journal_type",
      "default_account_id",
      "currency_code",
      "active",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "accounting",
        modelApiName: "journal_entry",
        filterFieldApiName: "journal_id",
        label: "Entries",
        icon: "book-open",
        accent: "primary",
        position: 1,
      },
    ],
  },
});
