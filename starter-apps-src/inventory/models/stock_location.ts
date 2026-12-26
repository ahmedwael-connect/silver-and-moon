import { defineModel, field } from "@silvermoon/sdk";

export const stockLocationModel = defineModel("stock_location", {
  label: "Locations",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Location Name",
      required: true,
    }),
    complete_name: field.raw("text", {
      label: "Full Path",
    }),
    code: field.raw("text", {
      label: "Short Code",
    }),
    parent_id: field.raw("many_to_one", {
      label: "Parent Location",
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
    usage: field.raw("select", {
      label: "Location Type",
      required: true,
      config: {
        defaultValue: "internal",
        options: [
          { color: "success", label: "Internal", value: "internal" },
          { color: "info", label: "Vendor", value: "vendor" },
          { color: "info", label: "Customer", value: "customer" },
          { color: "warning", label: "Inventory Loss", value: "inventory" },
          { color: "secondary", label: "Production", value: "production" },
          { color: "secondary", label: "Transit", value: "transit" },
          { color: "default", label: "View", value: "view" },
        ],
        widget: "badge",
      },
    }),
    barcode: field.raw("text", {
      label: "Barcode",
    }),
    scrap_location: field.raw("boolean", {
      label: "Is Scrap Location",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    return_location: field.raw("boolean", {
      label: "Is Return Location",
      config: {
        defaultValue: false,
        widget: "switch",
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
    displayFieldApiName: "complete_name",
    displayTemplate: "{complete_name}",
    defaultColumnApiNames: ["complete_name", "code", "usage", "warehouse_id", "is_active"],
    softDelete: true,
    statButtons: [
      {
        appApiName: "inventory",
        modelApiName: "stock_quant",
        filterFieldApiName: "location_id",
        label: "On Hand",
        icon: "boxes",
        position: 1,
      },
    ],
  },
  indexes: [
    {
      name: "ix_stock_location_wh_usage",
      fieldApiNames: ["warehouse_id", "usage"],
      isUnique: false,
    },
  ],
});
