import { defineModel, field } from "@silvermoon/sdk";

export const partnerModel = defineModel("partner", {
  label: "Partners",
  scope: "company",
  fields: {
    company_type: field.raw("select", {
      label: "Partner Type",
      config: {
        defaultValue: "company",
        options: [
          {
            color: "info",
            label: "Company",
            value: "company",
          },
          {
            color: "secondary",
            label: "Person",
            value: "person",
          },
        ],
        widget: "pills",
      },
    }),
    name: field.raw("text", {
      label: "Name",
      required: true,
    }),
    ref: field.raw("text", {
      label: "Internal Reference",
    }),
    title_id: field.raw("many_to_one", {
      label: "Title",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "contact_title",
        onDelete: "set_null",
      },
      config: {
        uiConditions: {
          visibleWhen: {
            field: "company_type",
            op: "eq",
            value: "person",
          },
        },
      },
    }),
    job_title: field.raw("text", {
      label: "Job Position",
      config: {
        uiConditions: {
          visibleWhen: {
            field: "company_type",
            op: "eq",
            value: "person",
          },
        },
      },
    }),
    avatar: field.raw("image", {
      label: "Avatar",
      config: {
        shape: "circle",
      },
    }),
    parent_id: field.raw("many_to_one", {
      label: "Parent Company",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "set_null",
      },
    }),
    address_type: field.raw("select", {
      label: "Address Type",
      config: {
        defaultValue: "contact",
        options: [
          {
            color: "info",
            label: "Contact",
            value: "contact",
          },
          {
            color: "success",
            label: "Invoice",
            value: "invoice",
          },
          {
            color: "warning",
            label: "Delivery",
            value: "delivery",
          },
          {
            color: "secondary",
            label: "Other",
            value: "other",
          },
        ],
        widget: "badge",
      },
    }),
    child_ids: field.raw("one_to_many", {
      label: "Contacts & Addresses",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "set_null",
        inverseFieldApiName: "parent_id",
        columns: ["name", "address_type", "email", "phone", "city"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: true,
      },
    }),
    is_customer: field.raw("boolean", {
      label: "Is Customer",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    is_vendor: field.raw("boolean", {
      label: "Is Vendor",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    tax_id: field.raw("text", {
      label: "Tax ID",
    }),
    commercial_register: field.raw("text", {
      label: "Commercial Register",
    }),
    credit_limit: field.raw("decimal", {
      label: "Credit Limit",
      config: {
        defaultValue: "0.00",
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
    is_vip: field.raw("boolean", {
      label: "VIP",
      config: {
        defaultValue: false,
        widget: "switch",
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
    email: field.raw("text", {
      label: "Email",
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
    mobile: field.raw("text", {
      label: "Mobile",
      config: {
        widget: "phone",
      },
    }),
    website: field.raw("text", {
      label: "Website",
      config: {
        widget: "url",
      },
    }),
    street: field.raw("text", {
      label: "Street",
    }),
    street2: field.raw("text", {
      label: "Street 2",
    }),
    city: field.raw("text", {
      label: "City",
    }),
    state: field.raw("text", {
      label: "State / Province",
    }),
    zip: field.raw("text", {
      label: "ZIP / Postal Code",
    }),
    country: field.raw("text", {
      label: "Country",
      config: {
        defaultValue: "EG",
      },
    }),
    language: field.raw("select", {
      label: "Language",
      config: {
        defaultValue: "en",
        options: [
          {
            color: "info",
            label: "English",
            value: "en",
          },
          {
            color: "success",
            label: "Arabic",
            value: "ar",
          },
        ],
        widget: "badge",
      },
    }),
    notes: field.raw("text", {
      label: "Internal Notes",
      config: {
        widget: "textarea",
      },
    }),
    active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    tag_ids: field.raw("many_to_many", {
      label: "Tags",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner_tag",
        onDelete: "cascade",
      },
      config: {
        widget: "tags",
      },
    }),
    bank_accounts: field.raw("one_to_many", {
      label: "Bank Accounts",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner_bank",
        onDelete: "cascade",
        inverseFieldApiName: "partner_id",
        columns: ["bank_name", "iban", "swift_bic", "currency_code", "is_default"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name} ({city})",
    defaultColumnApiNames: [
      "name",
      "company_type",
      "email",
      "phone",
      "city",
      "is_customer",
      "is_vendor",
      "is_vip",
    ],
    softDelete: true,
    formLayout: {
      headerFields: ["company_type", "name", "ref", "avatar"],
      sections: [
        {
          id: "contact_info",
          title: "Contact Information",
          fields: ["title_id", "job_title", "email", "phone", "mobile", "website"],
        },
        {
          id: "address",
          title: "Address",
          fields: ["street", "street2", "city", "state", "zip", "country"],
        },
      ],
      tabs: [
        {
          id: "contacts_addresses",
          title: "Contacts & Addresses",
          fields: ["parent_id", "address_type", "child_ids"],
        },
        {
          id: "sales_purchase",
          title: "Sales & Purchase",
          fields: [
            "is_customer",
            "is_vendor",
            "tier",
            "industry",
            "is_vip",
            "tag_ids",
            "language",
            "active",
          ],
        },
        {
          id: "accounting",
          title: "Accounting",
          fields: ["tax_id", "commercial_register", "credit_limit", "bank_accounts"],
        },
        {
          id: "internal_notes",
          title: "Internal Notes",
          fields: ["notes"],
        },
      ],
    },
    viewConfig: {
      defaultView: "table",
      defaultSortField: "name",
      defaultSortDir: "asc",
      kanban: {
        groupByField: "company_type",
        cardTitleField: "name",
        cardSubtitleField: "email",
        cardFields: ["phone", "city", "tier", "is_vip"],
      },
      rowDecorations: [
        {
          label: "VIP Partner",
          condition: {
            field: "is_vip",
            op: "eq",
            value: true,
          },
          tone: "success",
        },
        {
          label: "Archived",
          condition: {
            field: "active",
            op: "eq",
            value: false,
          },
          tone: "muted",
          strikethrough: true,
        },
      ],
    },
    statButtons: [
      {
        appApiName: "contacts",
        modelApiName: "partner",
        filterFieldApiName: "parent_id",
        label: "Contacts",
        icon: "users",
        position: 1,
      },
    ],
  },
  indexes: [
    {
      name: "ix_partner_name_city",
      fieldApiNames: ["name", "city"],
      isUnique: false,
    },
    {
      name: "ix_partner_email",
      fieldApiNames: ["email"],
      isUnique: false,
    },
  ],
});
