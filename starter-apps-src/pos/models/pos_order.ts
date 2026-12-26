import { defineModel, field } from "@silvermoon/sdk";

export const posOrderModel = defineModel("pos_order", {
  label: "POS Orders",
  scope: "company",
  fields: {
    order_number: field.raw("text", {
      label: "Receipt #",
      required: true,
      unique: true,
      config: {
        sequenceName: "pos_order_seq",
      },
    }),
    session_id: field.raw("many_to_one", {
      label: "POS Session",
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_session",
        onDelete: "set_null",
      },
    }),
    customer_id: field.raw("many_to_one", {
      label: "Customer",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "contact",
        onDelete: "set_null",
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
    partner_id: field.raw("many_to_one", {
      label: "Partner",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "set_null",
      },
    }),
    picking_id: field.raw("many_to_one", {
      label: "Delivery Transfer",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_picking",
        onDelete: "set_null",
      },
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "draft",
        options: [
          { label: "Draft", value: "draft", color: "default" },
          { label: "Paid", value: "paid", color: "success" },
          { label: "Refunded", value: "refunded", color: "destructive" },
        ],
        widget: "pills",
      },
    }),
    payment_method: field.raw("select", {
      label: "Payment Method",
      required: true,
      config: {
        defaultValue: "cash",
        options: [
          { label: "Cash", value: "cash", color: "success" },
          { label: "Card", value: "card", color: "info" },
          { label: "Split", value: "split", color: "warning" },
        ],
      },
    }),
    subtotal: field.raw("decimal", {
      label: "Subtotal",
      required: true,
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    discount_amount: field.raw("decimal", {
      label: "Discount",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    tax_amount: field.raw("decimal", {
      label: "Tax (14%)",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    total: field.raw("decimal", {
      label: "Total",
      required: true,
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    amount_tendered: field.raw("decimal", {
      label: "Amount Tendered",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    change_due: field.raw("decimal", {
      label: "Change Due",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    is_split_payment: field.raw("boolean", {
      label: "Split Payment",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    payment_ids: field.raw("one_to_many", {
      label: "Payments",
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_payment",
        onDelete: "cascade",
        inverseFieldApiName: "order_id",
        columns: ["payment_type", "amount", "payment_date", "reference"],
      },
    }),
  },
  settings: {
    displayFieldApiName: "order_number",
    defaultColumnApiNames: [
      "order_number",
      "session_id",
      "customer_id",
      "payment_method",
      "status",
      "total",
    ],
    softDelete: true,
  },
});
