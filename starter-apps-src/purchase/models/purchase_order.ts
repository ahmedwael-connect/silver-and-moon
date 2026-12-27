import { defineModel, field } from "@silvermoon/sdk";

export const purchaseOrderModel = defineModel("purchase_order", {
  label: "Purchase Orders",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Order Reference",
      config: {
        sequenceName: "purchase_order_seq",
        sequenceReadonly: true,
      },
    }),
    vendor_id: field.raw("many_to_one", {
      label: "Vendor",
      required: true,
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "restrict",
      },
    }),
    vendor_ref: field.raw("text", {
      label: "Vendor Reference",
    }),
    agreement_id: field.raw("many_to_one", {
      label: "Purchase Agreement",
      relation: {
        targetAppApiName: "purchase",
        targetModelApiName: "purchase_agreement",
        onDelete: "set_null",
      },
    }),
    warehouse_id: field.raw("many_to_one", {
      label: "Deliver To Warehouse",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "warehouse",
        onDelete: "set_null",
      },
    }),
    operation_type_id: field.raw("many_to_one", {
      label: "Receipt Operation Type",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "operation_type",
        onDelete: "set_null",
      },
    }),
    payment_term_id: field.raw("many_to_one", {
      label: "Payment Term",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "payment_term",
        onDelete: "set_null",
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
    order_date: field.raw("date", {
      label: "Order Date",
      required: true,
    }),
    date_planned: field.raw("date", {
      label: "Expected Arrival",
    }),
    currency_code: field.raw("text", {
      label: "Currency",
      config: {
        defaultValue: "EGP",
      },
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "draft",
        options: [
          { color: "default", label: "RFQ Draft", value: "draft" },
          { color: "info", label: "RFQ Sent", value: "sent" },
          { color: "warning", label: "To Approve", value: "to_approve" },
          { color: "success", label: "Purchase Order", value: "purchase" },
          { color: "secondary", label: "Locked", value: "done" },
          { color: "destructive", label: "Cancelled", value: "cancel" },
        ],
        widget: "badge",
      },
    }),
    receipt_status: field.raw("select", {
      label: "Receipt Status",
      config: {
        defaultValue: "pending",
        options: [
          { color: "default", label: "Pending", value: "pending" },
          { color: "warning", label: "Partially Received", value: "partial" },
          { color: "success", label: "Fully Received", value: "full" },
        ],
        widget: "badge",
      },
    }),
    billing_status: field.raw("select", {
      label: "Billing Status",
      config: {
        defaultValue: "nothing",
        options: [
          { color: "default", label: "Nothing to Bill", value: "nothing" },
          { color: "warning", label: "Waiting Bills", value: "to_bill" },
          { color: "success", label: "Fully Billed", value: "billed" },
        ],
        widget: "badge",
      },
    }),
    three_way_match: field.raw("select", {
      label: "3-Way Match",
      config: {
        defaultValue: "pending",
        options: [
          { color: "default", label: "Pending", value: "pending" },
          { color: "success", label: "Matched", value: "ok" },
          { color: "destructive", label: "Exception", value: "exception" },
        ],
        widget: "badge",
      },
    }),
    amount_untaxed: field.raw("decimal", {
      label: "Untaxed Amount",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
      },
    }),
    amount_tax: field.raw("decimal", {
      label: "Taxes",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
      },
    }),
    amount_total: field.raw("decimal", {
      label: "Total",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
        formula: "round(amount_untaxed + amount_tax, 2)",
      },
    }),
    approval_threshold: field.raw("decimal", {
      label: "Approval Threshold",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
      },
    }),
    notes: field.raw("text", {
      label: "Notes",
    }),
    line_ids: field.raw("one_to_many", {
      label: "Order Lines",
      relation: {
        targetAppApiName: "purchase",
        targetModelApiName: "purchase_order_line",
        onDelete: "cascade",
        inverseFieldApiName: "order_id",
        columns: [
          "product_id",
          "description",
          "qty_ordered",
          "qty_received",
          "qty_billed",
          "unit_price",
          "discount_pct",
          "tax_id",
          "subtotal",
          "line_total",
        ],
        sumColumns: ["subtotal", "line_total"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name} — {status}",
    defaultColumnApiNames: [
      "name",
      "vendor_id",
      "order_date",
      "date_planned",
      "status",
      "receipt_status",
      "billing_status",
      "three_way_match",
      "amount_total",
    ],
    softDelete: true,
    formLayout: {
      headerFields: ["name", "vendor_id", "status"],
      sections: [
        {
          id: "order_details",
          title: "Order Details",
          fields: ["vendor_ref", "agreement_id", "order_date", "date_planned", "currency_code"],
        },
        {
          id: "status_totals",
          title: "Status & Totals",
          fields: [
            "receipt_status",
            "billing_status",
            "three_way_match",
            "amount_untaxed",
            "amount_tax",
            "amount_total",
          ],
        },
      ],
      tabs: [
        {
          id: "order_lines",
          title: "Order Lines",
          fields: ["line_ids"],
        },
        {
          id: "other_info",
          title: "Other Information",
          fields: [
            "warehouse_id",
            "operation_type_id",
            "payment_term_id",
            "fiscal_position_id",
            "approval_threshold",
          ],
        },
        {
          id: "notes",
          title: "Notes",
          fields: ["notes"],
        },
      ],
    },
    statButtons: [
      {
        appApiName: "inventory",
        modelApiName: "stock_picking",
        filterFieldApiName: "origin",
        label: "Receipts",
        icon: "package-check",
        accent: "emerald",
        position: 1,
      },
      {
        appApiName: "accounting",
        modelApiName: "invoice",
        filterFieldApiName: "partner_id",
        label: "Vendor Bills",
        icon: "receipt",
        accent: "amber",
        position: 2,
      },
    ],
  },
  indexes: [
    {
      name: "ix_purchase_order_status_date",
      fieldApiNames: ["status", "order_date"],
      isUnique: false,
    },
  ],
});
