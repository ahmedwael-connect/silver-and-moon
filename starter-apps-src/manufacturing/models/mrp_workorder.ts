import { defineModel, field } from "@silvermoon/sdk";

export const mrpWorkorderModel = defineModel("mrp_workorder", {
  label: "Work Orders",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Operation",
      required: true,
    }),
    production_id: field.raw("many_to_one", {
      label: "Manufacturing Order",
      required: true,
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_production",
        onDelete: "cascade",
      },
    }),
    workcenter_id: field.raw("many_to_one", {
      label: "Work Center",
      required: true,
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_workcenter",
        onDelete: "restrict",
      },
    }),
    operation_id: field.raw("many_to_one", {
      label: "Routing Operation",
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_routing_operation",
        onDelete: "set_null",
      },
    }),
    sequence: field.raw("number", {
      label: "Sequence",
      config: {
        defaultValue: 10,
      },
    }),
    duration_expected: field.raw("decimal", {
      label: "Expected Duration (min)",
      config: {
        defaultValue: "0.00",
        precision: 10,
        scale: 2,
      },
    }),
    duration_real: field.raw("decimal", {
      label: "Real Duration (min)",
      config: {
        defaultValue: "0.00",
        precision: 10,
        scale: 2,
      },
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "pending",
        options: [
          { color: "default", label: "Pending", value: "pending" },
          { color: "info", label: "Ready", value: "ready" },
          { color: "warning", label: "In Progress", value: "progress" },
          { color: "success", label: "Done", value: "done" },
          { color: "destructive", label: "Cancelled", value: "cancelled" },
        ],
        widget: "badge",
      },
    }),
    quality_state: field.raw("select", {
      label: "Quality Check",
      config: {
        defaultValue: "none",
        options: [
          { color: "default", label: "None", value: "none" },
          { color: "success", label: "Pass", value: "pass" },
          { color: "destructive", label: "Fail", value: "fail" },
        ],
        widget: "pills",
      },
    }),
    operator_name: field.raw("text", {
      label: "Operator",
    }),
    work_instructions: field.raw("text", {
      label: "Work Instructions",
    }),
    date_start: field.raw("datetime", {
      label: "Start Date",
    }),
    date_finished: field.raw("datetime", {
      label: "Finished Date",
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name} ({status})",
    defaultColumnApiNames: [
      "production_id",
      "name",
      "workcenter_id",
      "sequence",
      "duration_expected",
      "duration_real",
      "quality_state",
      "status",
    ],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_mrp_workorder_prod_seq",
      fieldApiNames: ["production_id", "sequence"],
      isUnique: false,
    },
    {
      name: "ix_mrp_workorder_wc_status",
      fieldApiNames: ["workcenter_id", "status"],
      isUnique: false,
    },
  ],
});
