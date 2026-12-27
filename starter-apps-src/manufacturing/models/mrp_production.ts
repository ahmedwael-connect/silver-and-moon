import { defineModel, field } from "@silvermoon/sdk";

export const mrpProductionModel = defineModel("mrp_production", {
  label: "Manufacturing Orders",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Reference",
      config: {
        sequenceName: "mrp_production_seq",
        sequenceReadonly: true,
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      required: true,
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
    bom_id: field.raw("many_to_one", {
      label: "Bill of Materials",
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_bom",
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
    qty_producing: field.raw("decimal", {
      label: "Quantity to Produce",
      required: true,
      config: {
        defaultValue: "1.0000",
        precision: 12,
        scale: 4,
      },
    }),
    qty_produced: field.raw("decimal", {
      label: "Quantity Produced",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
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
    src_location_id: field.raw("many_to_one", {
      label: "Components Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    dst_location_id: field.raw("many_to_one", {
      label: "Finished Products Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    production_location_id: field.raw("many_to_one", {
      label: "Production Location",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "stock_location",
        onDelete: "set_null",
      },
    }),
    date_planned_start: field.raw("date", {
      label: "Scheduled Date",
    }),
    date_finished: field.raw("datetime", {
      label: "Finished Date",
    }),
    origin: field.raw("text", {
      label: "Source",
    }),
    priority: field.raw("select", {
      label: "Priority",
      config: {
        defaultValue: "normal",
        options: [
          { color: "default", label: "Normal", value: "normal" },
          { color: "destructive", label: "Urgent", value: "urgent" },
        ],
        widget: "pills",
      },
    }),
    component_availability: field.raw("select", {
      label: "Component Availability",
      config: {
        defaultValue: "not_checked",
        options: [
          { color: "default", label: "Not Checked", value: "not_checked" },
          { color: "success", label: "Available", value: "available" },
          { color: "warning", label: "Partial", value: "partial" },
          { color: "destructive", label: "Unavailable", value: "unavailable" },
        ],
        widget: "badge",
      },
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "draft",
        options: [
          { color: "default", label: "Draft", value: "draft" },
          { color: "info", label: "Confirmed", value: "confirmed" },
          { color: "warning", label: "In Progress", value: "in_progress" },
          { color: "secondary", label: "To Close", value: "to_close" },
          { color: "success", label: "Done", value: "done" },
          { color: "destructive", label: "Cancelled", value: "cancelled" },
        ],
        widget: "badge",
      },
    }),
    total_component_cost: field.raw("decimal", {
      label: "Total Component Cost",
      config: {
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
      },
    }),
    total_operation_cost: field.raw("decimal", {
      label: "Total Operation Cost",
      config: {
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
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
    notes: field.raw("text", {
      label: "Notes",
    }),
    workorder_ids: field.raw("one_to_many", {
      label: "Work Orders",
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_workorder",
        inverseFieldApiName: "production_id",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name} ({status})",
    defaultColumnApiNames: [
      "name",
      "product_id",
      "qty_producing",
      "qty_produced",
      "date_planned_start",
      "priority",
      "component_availability",
      "status",
    ],
    softDelete: true,
    formLayout: {
      headerFields: ["name", "product_id", "status", "priority"],
      sections: [
        {
          id: "production_details",
          title: "Production Details",
          fields: [
            "variant_id",
            "bom_id",
            "uom_id",
            "qty_producing",
            "qty_produced",
            "component_availability",
          ],
        },
        {
          id: "schedule_locations",
          title: "Schedule & Locations",
          fields: [
            "date_planned_start",
            "date_finished",
            "warehouse_id",
            "src_location_id",
            "dst_location_id",
            "production_location_id",
          ],
        },
      ],
      tabs: [
        {
          id: "work_orders",
          title: "Work Orders",
          fields: ["workorder_ids"],
        },
        {
          id: "costing",
          title: "Costing & Miscellaneous",
          fields: ["origin", "total_component_cost", "total_operation_cost", "unit_cost"],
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
      name: "ix_mrp_production_status_date",
      fieldApiNames: ["status", "date_planned_start"],
      isUnique: false,
    },
  ],
});
