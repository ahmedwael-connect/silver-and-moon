import { defineModel, field } from "@silvermoon/sdk";

export const contactModel = defineModel("contact", {
  label: "Contacts",
  scope: "company",
  fields: {
    full_name: field.raw("text", {
      label: "Full Name",
      required: true,
    }),
    email: field.raw("text", {
      label: "Email",
      required: true,
      unique: true,
      config: {
        widget: "email",
      },
    }),
    phone: field.raw("text", {
      label: "Phone",
      config: {
        widget: "phone",
      },
    }),
    job_title: field.raw("text", {
      label: "Job Title",
      config: {
        uiConditions: {
          visibleWhen: {
            field: "account_id",
            op: "isnull",
            value: false,
          },
        },
      },
    }),
    account_id: field.raw("many_to_one", {
      label: "Account",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "company_account",
        onDelete: "set_null",
      },
    }),
    lead_source: field.raw("select", {
      label: "Lead Source",
      config: {
        options: [
          {
            color: "info",
            label: "Website",
            value: "website",
          },
          {
            color: "success",
            label: "Referral",
            value: "referral",
          },
          {
            color: "warning",
            label: "Outbound",
            value: "outbound",
          },
          {
            color: "secondary",
            label: "Event",
            value: "event",
          },
          {
            color: "info",
            label: "Partner",
            value: "partner",
          },
          {
            color: "default",
            label: "Other",
            value: "other",
          },
        ],
        widget: "pills",
      },
    }),
    notes: field.raw("text", {
      label: "Notes",
    }),
    avatar: field.raw("image", {
      label: "Avatar",
      config: {
        shape: "circle",
      },
    }),
    business_card: field.raw("file", {
      label: "Business Card",
    }),
  },
  settings: {
    displayFieldApiName: "full_name",
    displayTemplate: "{full_name} — {job_title}",
    defaultColumnApiNames: [
      "full_name",
      "email",
      "phone",
      "job_title",
      "account_id",
      "lead_source",
    ],
    softDelete: true,
  },
});
