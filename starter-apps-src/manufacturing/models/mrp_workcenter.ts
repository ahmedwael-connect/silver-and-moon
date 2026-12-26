import { defineModel, field } from "@silvermoon/sdk";

export const mrpWorkcenterModel = defineModel("mrp_workcenter", {
  label: "Work Centers",
  scope: "company",
  fields: {
    code: field.raw("text", {
      label: "Code",
      required: true,
    }),
    name: field.raw("text", {
      label: "Name",
      required: true,
    }),
    capacity: field.raw("decimal", {
      label: "Capacity",
      config: {
        defaultValue: "1.00",
        precision: 10,
        scale: 2,
      },
    }),
    time_efficiency_pct: field.raw("decimal", {
      label: "Time Efficiency (%)",
      config: {
        defaultValue: "100.00",
        precision: 6,
        scale: 2,
      },
    }),
    oee_target_pct: field.raw("decimal", {
      label: "OEE Target (%)",
      config: {
        defaultValue: "90.00",
        precision: 5,
        scale: 2,
      },
    }),
    costs_hour: field.raw("decimal", {
      label: "Cost per Hour",
      config: {
        defaultValue: "0.00",
        precision: 12,
        scale: 2,
      },
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "available",
        options: [
          { color: "success", label: "Available", value: "available" },
          { color: "info", label: "Running", value: "running" },
          { color: "warning", label: "Maintenance", value: "maintenance" },
          { color: "destructive", label: "Blocked", value: "blocked" },
        ],
        widget: "badge",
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
    displayTemplate: "{code} - {name}",
    defaultColumnApiNames: [
      "code",
      "name",
      "capacity",
      "time_efficiency_pct",
      "oee_target_pct",
      "costs_hour",
      "status",
      "is_active",
    ],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_mrp_workcenter_code",
      fieldApiNames: ["code"],
      isUnique: true,
    },
  ],
});
