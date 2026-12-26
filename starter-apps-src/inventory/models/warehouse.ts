import { defineModel, field } from "@silvermoon/sdk";

export const warehouseModel = defineModel("warehouse", {
  label: "Warehouses",
  scope: "company",
  fields: {
    code: field.raw("text", {
      label: "Warehouse Code",
      required: true,
      unique: true,
    }),
    name: field.raw("text", {
      label: "Warehouse Name",
      required: true,
    }),
    city: field.raw("text", {
      label: "City",
    }),
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    photo: field.raw("image", {
      label: "Warehouse Photo",
      config: {
        shape: "square",
      },
    }),
    reception_steps: field.raw("select", {
      label: "Incoming Shipments",
      config: {
        defaultValue: "1_step",
        options: [
          { color: "default", label: "Receive directly (1 step)", value: "1_step" },
          { color: "info", label: "Input then stock (2 steps)", value: "2_step" },
          { color: "warning", label: "Input, quality, then stock (3 steps)", value: "3_step" },
        ],
        widget: "select",
      },
    }),
    delivery_steps: field.raw("select", {
      label: "Outgoing Shipments",
      config: {
        defaultValue: "1_step",
        options: [
          { color: "default", label: "Ship directly (1 step)", value: "1_step" },
          { color: "info", label: "Output then ship (2 steps)", value: "2_step" },
          { color: "warning", label: "Pick, pack, then ship (3 steps)", value: "3_step" },
        ],
        widget: "select",
      },
    }),
    manufacture_to_resupply: field.raw("boolean", {
      label: "Manufacture to Resupply",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    buy_to_resupply: field.raw("boolean", {
      label: "Buy to Resupply",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    lot_stock_location_id: field.raw("many_to_one", {
      label: "Stock Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    input_location_id: field.raw("many_to_one", {
      label: "Input Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    quality_location_id: field.raw("many_to_one", {
      label: "Quality Control Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    packing_location_id: field.raw("many_to_one", {
      label: "Packing Zone",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    output_location_id: field.raw("many_to_one", {
      label: "Output Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{code} — {name}",
    defaultColumnApiNames: ["code", "name", "city", "is_active"],
    softDelete: true,
    statButtons: [
      {
        appApiName: "inventory",
        modelApiName: "stock_level",
        filterFieldApiName: "warehouse_id",
        label: "Stock Levels",
        icon: "boxes",
        position: 1,
      },
      {
        appApiName: "inventory",
        modelApiName: "stock_move",
        filterFieldApiName: "warehouse_id",
        label: "Moves",
        icon: "arrow-left-right",
        position: 2,
      },
      {
        appApiName: "inventory",
        modelApiName: "stock_location",
        filterFieldApiName: "warehouse_id",
        label: "Locations",
        icon: "map-pin",
        position: 3,
      },
      {
        appApiName: "inventory",
        modelApiName: "operation_type",
        filterFieldApiName: "warehouse_id",
        label: "Operation Types",
        icon: "layers",
        position: 4,
      },
      {
        appApiName: "inventory",
        modelApiName: "stock_picking",
        filterFieldApiName: "warehouse_id",
        label: "Transfers",
        icon: "truck",
        position: 5,
      },
    ],
  },
});
