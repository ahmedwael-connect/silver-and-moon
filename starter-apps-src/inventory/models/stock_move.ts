import { defineModel, field } from "@silvermoon/sdk";

export const stockMoveModel = defineModel("stock_move", {
  label: "Stock Moves",
  scope: "company",
  fields: {
    move_number: field.raw("text", {
      label: "Move Number",
      config: {
        sequenceName: "stock_move_seq",
        sequenceReadonly: true,
      },
    }),
    move_type: field.raw("select", {
      label: "Move Type",
      required: true,
      config: {
        options: [
          {
            color: "success",
            label: "Receipt",
            value: "receipt",
          },
          {
            color: "warning",
            label: "Delivery",
            value: "delivery",
          },
          {
            color: "info",
            label: "Adjustment",
            value: "adjustment",
          },
        ],
        widget: "pills",
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      required: true,
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "product",
        onDelete: "restrict",
      },
    }),
    warehouse_id: field.raw("many_to_one", {
      label: "Warehouse",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "warehouse",
        onDelete: "restrict",
      },
    }),
    quantity: field.raw("number", {
      label: "Quantity",
      required: true,
      config: {
        defaultValue: 1,
      },
    }),
    move_date: field.raw("date", {
      label: "Move Date",
      required: true,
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
            label: "Done",
            value: "done",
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
    reference: field.raw("text", {
      label: "Reference",
      config: {
        uiConditions: {
          visibleWhen: {
            field: "move_type",
            op: "ne",
            value: "internal",
          },
        },
      },
    }),
    notes: field.raw("text", {
      label: "Notes",
    }),
    delivery_note: field.raw("file", {
      label: "Delivery Note",
    }),
  },
  settings: {
    displayFieldApiName: "move_number",
    displayTemplate: "{move_number} ({move_type})",
    defaultColumnApiNames: [
      "move_number",
      "move_type",
      "product_id",
      "warehouse_id",
      "quantity",
      "move_date",
      "status",
    ],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_stock_move_status_date",
      fieldApiNames: ["status", "move_date"],
      isUnique: false,
    },
  ],
});
