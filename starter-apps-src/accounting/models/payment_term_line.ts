import { defineModel, field } from "@silvermoon/sdk";

export const paymentTermLineModel = defineModel("payment_term_line", {
  label: "Payment Term Lines",
  scope: "company",
  fields: {
    payment_term_id: field.raw("many_to_one", {
      label: "Payment Term",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "payment_term",
        onDelete: "cascade",
      },
    }),
    value_type: field.raw("select", {
      label: "Value Type",
      config: {
        defaultValue: "balance",
        options: [
          {
            color: "info",
            label: "Percent",
            value: "percent",
          },
          {
            color: "success",
            label: "Balance",
            value: "balance",
          },
          {
            color: "secondary",
            label: "Fixed Amount",
            value: "fixed",
          },
        ],
        widget: "pills",
      },
    }),
    value_amount: field.raw("decimal", {
      label: "Value",
      config: {
        defaultValue: "0.00",
        precision: 10,
        scale: 2,
      },
    }),
    nb_days: field.raw("number", {
      label: "Number of Days",
      config: {
        defaultValue: 0,
      },
    }),
  },
  settings: {
    displayFieldApiName: "value_type",
    defaultColumnApiNames: ["payment_term_id", "value_type", "value_amount", "nb_days"],
    softDelete: true,
  },
});
