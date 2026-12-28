import { defineModel, field } from "@silvermoon/sdk";

export const salesOrderModel = defineModel("sales_order", {
  label: "Sales Orders",
  scope: "company",
  fields: {
    order_number: field.raw("text", {
      label: "Order Number",
      config: {
        sequenceName: "sales_order_seq",
        sequenceReadonly: true,
      },
    }),
    title: field.raw("text", {
      label: "Order Title",
      required: true,
    }),
    customer_id: field.raw("many_to_one", {
      label: "Customer",
      required: true,
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "contact",
        onDelete: "restrict",
      },
    }),
    account_id: field.raw("many_to_one", {
      label: "Account",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "company_account",
        onDelete: "set_null",
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "product",
        onDelete: "set_null",
      },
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
            color: "info",
            label: "Quoted",
            value: "quoted",
          },
          {
            color: "info",
            label: "Confirmed",
            value: "confirmed",
          },
          {
            color: "success",
            label: "Invoiced",
            value: "invoiced",
          },
          {
            color: "destructive",
            label: "Cancelled",
            value: "cancelled",
          },
        ],
        widget: "badge",
      },
    }),
    priority: field.raw("select", {
      label: "Priority",
      config: {
        options: [
          {
            color: "secondary",
            label: "Low",
            value: "low",
          },
          {
            color: "info",
            label: "Medium",
            value: "medium",
          },
          {
            color: "warning",
            label: "High",
            value: "high",
          },
        ],
        widget: "pills",
      },
    }),
    order_date: field.raw("date", {
      label: "Order Date",
      required: true,
    }),
    quantity: field.raw("number", {
      label: "Quantity",
      required: false,
      config: {
        defaultValue: 1,
      },
    }),
    unit_price: field.raw("decimal", {
      label: "Unit Price",
      required: false,
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
    discount_pct: field.raw("decimal", {
      label: "Discount (%)",
      config: {
        defaultValue: "0.00",
        precision: 5,
        scale: 2,
        widget: "percentage",
        uiConditions: {
          readonlyWhen: {
            field: "status",
            op: "in",
            value: ["confirmed", "invoiced", "cancelled"],
          },
        },
      },
    }),
    subtotal: field.raw("decimal", {
      label: "Subtotal",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
      },
    }),
    tax_rate: field.raw("decimal", {
      label: "Tax Rate (%)",
      config: {
        defaultValue: "14.00",
        precision: 5,
        scale: 2,
        widget: "percentage",
      },
    }),
    tax_amount: field.raw("decimal", {
      label: "Tax Amount",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "round(subtotal * (tax_rate / 100), 2)",
      },
    }),
    total: field.raw("decimal", {
      label: "Total",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "round(subtotal + tax_amount, 2)",
      },
    }),
    notes: field.raw("text", {
      label: "Notes",
    }),
    po_attachment: field.raw("file", {
      label: "Customer PO",
    }),
    delivery_status: field.raw("select", {
      label: "Delivery Status",
      config: {
        defaultValue: "pending",
        options: [
          {
            color: "default",
            label: "Pending",
            value: "pending",
          },
          {
            color: "info",
            label: "Packed",
            value: "packed",
          },
          {
            color: "warning",
            label: "Shipped",
            value: "shipped",
          },
          {
            color: "success",
            label: "Delivered",
            value: "delivered",
          },
        ],
        widget: "badge",
      },
    }),
    order_lines: field.raw("one_to_many", {
      label: "Order Lines",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "sales_order_line",
        onDelete: "cascade",
        inverseFieldApiName: "order_id",
        columns: [
          "catalog_product_id",
          "description",
          "quantity",
          "unit_price",
          "discount_pct",
          "line_total",
        ],
        sumColumns: ["line_total"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
    line_count: field.raw("number", {
      label: "Line Count",
      config: {
        defaultValue: 0,
        formula: "countLines(order_lines)",
      },
    }),
    lines_total: field.raw("decimal", {
      label: "Lines Total",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "sumLines(order_lines, line_total)",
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
    pricelist_id: field.raw("many_to_one", {
      label: "Pricelist",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "pricelist",
        onDelete: "set_null",
      },
    }),
    sales_team_id: field.raw("many_to_one", {
      label: "Sales Team",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "sales_team",
        onDelete: "set_null",
      },
    }),
    invoice_status: field.raw("select", {
      label: "Invoice Status",
      config: {
        defaultValue: "nothing",
        options: [
          {
            color: "default",
            label: "Nothing to Invoice",
            value: "nothing",
          },
          {
            color: "warning",
            label: "To Invoice",
            value: "to_invoice",
          },
          {
            color: "success",
            label: "Fully Invoiced",
            value: "invoiced",
          },
        ],
        widget: "badge",
      },
    }),
    invoicing_policy: field.raw("select", {
      label: "Invoicing Policy",
      config: {
        defaultValue: "ordered",
        options: [
          {
            color: "info",
            label: "Ordered Quantities",
            value: "ordered",
          },
          {
            color: "secondary",
            label: "Delivered Quantities",
            value: "delivered",
          },
        ],
        widget: "badge",
      },
    }),
    validity_date: field.raw("date", {
      label: "Expiration Date",
    }),
    warehouse_ref_id: field.raw("text", {
      label: "Warehouse Reference",
    }),
    payment_term_ref_id: field.raw("text", {
      label: "Payment Term Reference",
    }),
    fiscal_position_ref_id: field.raw("text", {
      label: "Fiscal Position Reference",
    }),
    crm_lead_ref_id: field.raw("text", {
      label: "CRM Lead Reference",
    }),
  },
  settings: {
    displayFieldApiName: "order_number",
    displayTemplate: "{order_number} — {title}",
    defaultColumnApiNames: [
      "order_number",
      "title",
      "customer_id",
      "status",
      "priority",
      "order_date",
      "total",
    ],
    softDelete: true,
    formLayout: {
      headerFields: ["order_number", "title", "status", "priority"],
      hiddenFields: ["quantity", "unit_price"],
      sections: [
        {
          id: "customer_order",
          title: "Customer & Order",
          fields: [
            "customer_id",
            "partner_id",
            "account_id",
            "order_date",
            "validity_date",
            "pricelist_id",
            "sales_team_id",
          ],
        },
        {
          id: "pricing_summary",
          title: "Pricing & Delivery",
          fields: [
            "product_id",
            "quantity",
            "unit_price",
            "discount_pct",
            "subtotal",
            "tax_rate",
            "tax_amount",
            "total",
            "delivery_status",
          ],
        },
      ],
      tabs: [
        {
          id: "order_lines",
          title: "Order Lines",
          fields: ["order_lines", "line_count", "lines_total"],
        },
        {
          id: "other_info",
          title: "Other Information",
          fields: [
            "invoice_status",
            "invoicing_policy",
            "po_attachment",
            "warehouse_ref_id",
            "payment_term_ref_id",
            "fiscal_position_ref_id",
            "crm_lead_ref_id",
          ],
        },
        {
          id: "notes",
          title: "Notes",
          fields: ["notes"],
        },
      ],
    },
  },
  indexes: [
    {
      name: "ix_sales_order_status_date",
      fieldApiNames: ["status", "order_date"],
      isUnique: false,
    },
  ],
});
