import { defineModel, field } from "@silvermoon/sdk";

export const stockRuleModel = defineModel("stock_rule", {
  label: "Push/Pull Rules",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Rule Name",
      required: true,
    }),
    route_id: field.raw("many_to_one", {
      label: "Route",
      required: true,
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_route",
        onDelete: "cascade",
      },
    }),
    action: field.raw("select", {
      label: "Action",
      required: true,
      config: {
        defaultValue: "pull",
        options: [
          { color: "info", label: "Pull From", value: "pull" },
          { color: "warning", label: "Push To", value: "push" },
          { color: "secondary", label: "Pull & Push", value: "pull_push" },
          { color: "success", label: "Buy", value: "buy" },
          { color: "default", label: "Manufacture", value: "manufacture" },
        ],
        widget: "badge",
      },
    }),
    operation_type_id: field.raw("many_to_one", {
      label: "Operation Type",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "operation_type",
        onDelete: "set_null",
      },
    }),
    src_location_id: field.raw("many_to_one", {
      label: "Source Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    dst_location_id: field.raw("many_to_one", {
      label: "Destination Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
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
    procure_method: field.raw("select", {
      label: "Supply Method",
      required: true,
      config: {
        defaultValue: "make_to_stock",
        options: [
          { color: "success", label: "Take From Stock", value: "make_to_stock" },
          { color: "info", label: "Trigger Another Rule", value: "make_to_order" },
        ],
        widget: "select",
      },
    }),
    sequence: field.raw("number", {
      label: "Sequence",
      config: {
        defaultValue: 20,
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
    defaultColumnApiNames: [
      "name",
      "route_id",
      "action",
      "src_location_id",
      "dst_location_id",
      "procure_method",
      "is_active",
    ],
    softDelete: true,
  },
});
