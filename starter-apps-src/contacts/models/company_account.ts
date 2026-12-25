import { defineModel, field } from "@silvermoon/sdk";

export const companyAccountModel = defineModel("company_account", {
  label: "Accounts",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Account Name",
      required: true,
      unique: true,
    }),
    industry: field.raw("select", {
      label: "Industry",
      config: {
        options: [
          {
            color: "info",
            label: "Technology",
            value: "technology",
          },
          {
            color: "success",
            label: "Retail",
            value: "retail",
          },
          {
            color: "warning",
            label: "Manufacturing",
            value: "manufacturing",
          },
          {
            color: "destructive",
            label: "Healthcare",
            value: "healthcare",
          },
          {
            color: "secondary",
            label: "Finance",
            value: "finance",
          },
          {
            color: "info",
            label: "Services",
            value: "services",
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
    tier: field.raw("select", {
      label: "Tier",
      config: {
        options: [
          {
            color: "info",
            label: "Enterprise",
            value: "enterprise",
          },
          {
            color: "success",
            label: "Mid-Market",
            value: "mid_market",
          },
          {
            color: "warning",
            label: "SMB",
            value: "smb",
          },
          {
            color: "secondary",
            label: "Startup",
            value: "startup",
          },
        ],
        widget: "badge",
      },
    }),
    tax_registration_number: field.raw("text", {
      label: "Tax Registration Number",
      config: {
        uiConditions: {
          visibleWhen: {
            field: "is_vip",
            op: "eq",
            value: true,
          },
          requiredWhen: {
            field: "tier",
            op: "eq",
            value: "enterprise",
          },
        },
      },
    }),
    commercial_register: field.raw("text", {
      label: "Commercial Register",
      config: {
        uiConditions: {
          visibleWhen: {
            field: "industry",
            op: "ne",
            value: "other",
          },
        },
      },
    }),
    phone: field.raw("text", {
      label: "Phone",
    }),
    city: field.raw("text", {
      label: "City",
    }),
    country: field.raw("text", {
      label: "Country",
      config: {
        defaultValue: "EG",
      },
    }),
    is_vip: field.raw("boolean", {
      label: "VIP Account",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    logo: field.raw("image", {
      label: "Account Logo",
      config: {
        shape: "square",
      },
    }),
    rating: field.raw("number", {
      label: "Account Rating",
      config: {
        widget: "rating",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name} ({city})",
    defaultColumnApiNames: ["name", "industry", "tier", "city", "country", "is_vip"],
    softDelete: true,
    statButtons: [
      {
        appApiName: "contacts",
        modelApiName: "contact",
        filterFieldApiName: "account_id",
        label: "Contacts",
        icon: "users",
        position: 1,
      },
    ],
  },
  indexes: [
    {
      name: "ix_account_name_industry",
      fieldApiNames: ["name", "industry"],
      isUnique: false,
    },
  ],
});
