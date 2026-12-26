import { defineModel, field } from "@silvermoon/sdk";

export const salesTeamModel = defineModel("sales_team", {
  label: "Sales Teams",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Team Name",
      required: true,
    }),
    code: field.raw("text", {
      label: "Code",
    }),
    leader_name: field.raw("text", {
      label: "Team Leader",
    }),
    email_alias: field.raw("text", {
      label: "Email Alias",
    }),
    invoiced_target: field.raw("decimal", {
      label: "Invoiced Target",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
      },
    }),
    use_quotations: field.raw("boolean", {
      label: "Use Quotations",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    use_opportunities: field.raw("boolean", {
      label: "Use Opportunities",
      config: {
        defaultValue: true,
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
    displayFieldApiName: "name",
    defaultColumnApiNames: [
      "name",
      "code",
      "leader_name",
      "invoiced_target",
      "use_quotations",
      "use_opportunities",
      "is_active",
    ],
    softDelete: true,
  },
});
