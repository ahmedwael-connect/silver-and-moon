import { defineModel, field } from "@silvermoon/sdk";

export const posSessionModel = defineModel("pos_session", {
  label: "POS Sessions",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Session Name",
      required: true,
      unique: true,
    }),
    cashier_name: field.raw("text", {
      label: "Cashier",
      required: true,
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "opening",
        options: [
          { label: "Opening", value: "opening", color: "warning" },
          { label: "Open", value: "open", color: "success" },
          { label: "Closed", value: "closed", color: "default" },
        ],
        widget: "pills",
      },
    }),
    opened_at: field.raw("datetime", {
      label: "Opened At",
    }),
    closed_at: field.raw("datetime", {
      label: "Closed At",
    }),
    opening_cash: field.raw("decimal", {
      label: "Opening Cash",
      required: true,
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    closing_cash: field.raw("decimal", {
      label: "Closing Cash",
      config: {
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    config_id: field.raw("many_to_one", {
      label: "POS Config",
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_config",
        onDelete: "set_null",
      },
    }),
    cash_in_total: field.raw("decimal", {
      label: "Cash In Total",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    cash_out_total: field.raw("decimal", {
      label: "Cash Out Total",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    expected_cash: field.raw("decimal", {
      label: "Expected Cash",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    cash_difference: field.raw("decimal", {
      label: "Cash Difference",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
        formula: "round(closing_cash - expected_cash, 2)",
      },
    }),
    journal_entry_id: field.raw("many_to_one", {
      label: "Journal Entry",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "journal_entry",
        onDelete: "set_null",
      },
    }),
    notes: field.raw("text", {
      label: "Shift Notes",
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "cashier_name", "status", "opening_cash", "closing_cash"],
    softDelete: true,
    statButtons: [
      {
        appApiName: "pos",
        modelApiName: "pos_order",
        filterFieldApiName: "session_id",
        label: "Session Sales",
        icon: "receipt",
        position: 1,
        domain: {
          field: "status",
          op: "eq",
          value: "paid",
        },
        hideWhenZero: false,
        metric: "sum",
        metricField: "total",
        metricFormat: "currency",
        accent: "emerald",
        openSingleDirectly: false,
      },
    ],
  },
});
