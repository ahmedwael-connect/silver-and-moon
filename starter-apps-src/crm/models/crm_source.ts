import { defineModel, field } from "@silvermoon/sdk";

export const crmSourceModel = defineModel("crm_source", {
  label: "Lead Sources",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Source Name",
      required: true,
    }),
    channel: field.raw("select", {
      label: "Channel",
      config: {
        defaultValue: "website",
        options: [
          { color: "info", label: "Website", value: "website" },
          { color: "default", label: "Email", value: "email" },
          { color: "success", label: "Referral", value: "referral" },
          { color: "warning", label: "Social", value: "social" },
          { color: "secondary", label: "Event", value: "event" },
          { color: "destructive", label: "Outbound", value: "outbound" },
          { color: "secondary", label: "Other", value: "other" },
        ],
        widget: "badge",
      },
    }),
    campaign_name: field.raw("text", {
      label: "Campaign Name",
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
    defaultColumnApiNames: ["name", "channel", "campaign_name", "is_active"],
    softDelete: true,
  },
  indexes: [],
});
