import { defineModel, field } from "@silvermoon/sdk";

export const stockPickingModel = defineModel("stock_picking", {
  label: "Transfers",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Reference",
      config: {
        sequenceName: "stock_picking_seq",
        sequenceReadonly: true,
      },
    }),
    operation_type_id: field.raw("many_to_one", {
      label: "Operation Type",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "operation_type",
        onDelete: "restrict",
      },
    }),
    warehouse_id: field.raw("many_to_one", {
      label: "Warehouse",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "warehouse",
        onDelete: "set_null",
      },
    }),
    partner_id: field.raw("many_to_one", {
      label: "Contact",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "set_null",
      },
    }),
    src_location_id: field.raw("many_to_one", {
      label: "Source Location",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "restrict",
      },
    }),
    dst_location_id: field.raw("many_to_one", {
      label: "Destination Location",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "restrict",
      },
    }),
    scheduled_date: field.raw("date", {
      label: "Scheduled Date",
    }),
    date_done: field.raw("datetime", {
      label: "Effective Date",
    }),
    origin: field.raw("text", {
      label: "Source Document",
    }),
    backorder_id: field.raw("many_to_one", {
      label: "Backorder Of",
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
          { color: "default", label: "Draft", value: "draft" },
          { color: "warning", label: "Waiting", value: "waiting" },
          { color: "info", label: "Ready", value: "ready" },
          { color: "success", label: "Done", value: "done" },
          { color: "destructive", label: "Cancelled", value: "cancelled" },
        ],
        widget: "badge",
      },
    }),
    priority: field.raw("select", {
      label: "Priority",
      config: {
        defaultValue: "normal",
        options: [
          { color: "default", label: "Normal", value: "normal" },
          { color: "warning", label: "Urgent", value: "urgent" },
        ],
        widget: "pills",
      },
    }),
    note: field.raw("text", {
      label: "Notes",
    }),
    move_ids: field.raw("one_to_many", {
      label: "Operations",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_move",
        onDelete: "cascade",
        inverseFieldApiName: "picking_id",
        columns: ["catalog_product_id", "qty_demand", "qty_done", "lot_id", "status"],
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name}",
    defaultColumnApiNames: [
      "name",
      "operation_type_id",
      "partner_id",
      "src_location_id",
      "dst_location_id",
      "scheduled_date",
      "status",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "inventory",
        modelApiName: "stock_move",
        filterFieldApiName: "picking_id",
        label: "Moves",
        icon: "arrow-left-right",
        position: 1,
      },
    ],
  },
  indexes: [
    {
      name: "ix_stock_picking_status_sched",
      fieldApiNames: ["status", "scheduled_date"],
      isUnique: false,
    },
  ],
});
