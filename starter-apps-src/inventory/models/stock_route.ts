import { defineModel, field } from "@silvermoon/sdk";

export const stockRouteModel = defineModel("stock_route", {
  label: "Routes",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Route Name",
      required: true,
    }),
    code: field.raw("text", {
      label: "Code",
    }),
    warehouse_selectable: field.raw("boolean", {
      label: "Applicable on Warehouses",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    product_selectable: field.raw("boolean", {
      label: "Applicable on Products",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    sale_selectable: field.raw("boolean", {
      label: "Selectable on Sales Order Line",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    sequence: field.raw("number", {
      label: "Sequence",
      config: {
        defaultValue: 10,
      },
    }),
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    rule_ids: field.raw("one_to_many", {
      label: "Rules",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_rule",
        onDelete: "cascade",
        inverseFieldApiName: "route_id",
        columns: ["name", "action", "operation_type_id", "src_location_id", "dst_location_id"],
        allowLinkExisting: true,
        allowCreateNew: true,
        allowReassign: true,
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: [
      "name",
      "code",
      "warehouse_selectable",
      "product_selectable",
      "sequence",
      "is_active",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "inventory",
        modelApiName: "stock_rule",
        filterFieldApiName: "route_id",
        label: "Rules",
        icon: "git-branch",
        position: 1,
      },
    ],
  },
});
