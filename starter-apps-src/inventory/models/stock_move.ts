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
          {
            color: "secondary",
            label: "Internal",
            value: "internal",
          },
        ],
        widget: "pills",
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      required: false,
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "product",
        onDelete: "restrict",
      },
    }),
    warehouse_id: field.raw("many_to_one", {
      label: "Warehouse",
      required: false,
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
            color: "warning",
            label: "Waiting",
            value: "waiting",
          },
          {
            color: "info",
            label: "Ready",
            value: "ready",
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
    picking_id: field.raw("many_to_one", {
      label: "Transfer",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_picking",
        onDelete: "cascade",
      },
    }),
    catalog_product_id: field.raw("many_to_one", {
      label: "Catalog Product",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "restrict",
      },
    }),
    variant_id: field.raw("many_to_one", {
      label: "Product Variant",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_variant",
        onDelete: "set_null",
      },
    }),
    uom_id: field.raw("many_to_one", {
      label: "Unit of Measure",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "uom",
        onDelete: "set_null",
      },
    }),
    src_location_id: field.raw("many_to_one", {
      label: "Source Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "restrict",
      },
    }),
    dst_location_id: field.raw("many_to_one", {
      label: "Destination Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "restrict",
      },
    }),
    lot_id: field.raw("many_to_one", {
      label: "Lot / Serial Number",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_lot",
        onDelete: "set_null",
      },
    }),
    qty_demand: field.raw("decimal", {
      label: "Demand Qty",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    qty_done: field.raw("decimal", {
      label: "Done Qty",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    unit_cost: field.raw("decimal", {
      label: "Unit Cost",
      config: {
        defaultValue: "0.0000",
        precision: 14,
        scale: 4,
      },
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
