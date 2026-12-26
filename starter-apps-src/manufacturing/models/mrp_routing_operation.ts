import { defineModel, field } from "@silvermoon/sdk";

export const mrpRoutingOperationModel = defineModel("mrp_routing_operation", {
  label: "Routing Operations",
  scope: "company",
  fields: {
    bom_id: field.raw("many_to_one", {
      label: "Bill of Materials",
      required: true,
      relation: {
        targetAppApiName: "manufacturing",
        targetModelApiName: "mrp_bom",
        onDelete: "cascade",
      },
    }),
    name: field.raw("text", {
      label: "Operation",
      required: true,
    }),
    sequence: field.raw("number", {
      label: "Sequence",
      config: {
        defaultValue: 10,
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
    time_cycle_manual: field.raw("decimal", {
      label: "Default Duration (min)",
      config: {
        defaultValue: "15.00",
        precision: 10,
        scale: 2,
      },
    }),
    work_instructions: field.raw("text", {
      label: "Work Instructions",
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["sequence", "name", "workcenter_id", "time_cycle_manual"],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_mrp_routing_op_bom_seq",
      fieldApiNames: ["bom_id", "sequence"],
      isUnique: false,
    },
  ],
});
