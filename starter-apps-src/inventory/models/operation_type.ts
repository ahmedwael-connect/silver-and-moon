import { defineModel, field } from "@silvermoon/sdk";

export const operationTypeModel = defineModel("operation_type", {
  label: "Operation Types",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Operation Type",
      required: true,
    }),
    code: field.raw("select", {
      label: "Type of Operation",
      required: true,
      config: {
        defaultValue: "incoming",
        options: [
          { color: "success", label: "Receipt", value: "incoming" },
          { color: "warning", label: "Delivery", value: "outgoing" },
          { color: "info", label: "Internal Transfer", value: "internal" },
          { color: "secondary", label: "Manufacturing", value: "mrp_operation" },
          { color: "default", label: "Returns", value: "returns" },
        ],
        widget: "badge",
      },
    }),
    sequence_prefix: field.raw("text", {
      label: "Reference Prefix",
      required: true,
    }),
    warehouse_id: field.raw("many_to_one", {
      label: "Warehouse",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "warehouse",
        onDelete: "set_null",
      },
    }),
    default_src_location_id: field.raw("many_to_one", {
      label: "Default Source Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    default_dst_location_id: field.raw("many_to_one", {
      label: "Default Destination Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    backorder_policy: field.raw("select", {
      label: "Create Backorder",
      required: true,
      config: {
        defaultValue: "ask",
        options: [
          { color: "info", label: "Ask", value: "ask" },
          { color: "success", label: "Always", value: "always" },
          { color: "default", label: "Never", value: "never" },
        ],
        widget: "select",
      },
    }),
    return_operation_type_id: field.raw("many_to_one", {
      label: "Operation Type for Returns",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "operation_type",
        onDelete: "set_null",
      },
    }),
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{sequence_prefix} — {name}",
    defaultColumnApiNames: [
      "name",
      "code",
      "sequence_prefix",
      "warehouse_id",
      "backorder_policy",
      "is_active",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "inventory",
        modelApiName: "stock_picking",
        filterFieldApiName: "operation_type_id",
        label: "Transfers",
        icon: "truck",
        position: 1,
      },
    ],
  },
});
