import { defineModel, field } from "@silvermoon/sdk";

export const crmLeadModel = defineModel("crm_lead", {
  label: "Opportunities & Leads",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Opportunity Title",
      required: true,
    }),
    lead_type: field.raw("select", {
      label: "Type",
      config: {
        defaultValue: "opportunity",
        options: [
          { color: "secondary", label: "Lead", value: "lead" },
          { color: "info", label: "Opportunity", value: "opportunity" },
        ],
        widget: "pills",
      },
    }),
    partner_id: field.raw("many_to_one", {
      label: "Partner",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "set_null",
      },
    }),
    contact_id: field.raw("many_to_one", {
      label: "Contact",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "contact",
        onDelete: "set_null",
      },
    }),
    account_id: field.raw("many_to_one", {
      label: "Company Account",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "company_account",
        onDelete: "set_null",
      },
    }),
    contact_name: field.raw("text", {
      label: "Contact Name",
    }),
    email: field.raw("text", {
      label: "Email",
    }),
    phone: field.raw("text", {
      label: "Phone",
    }),
    sales_team_id: field.raw("many_to_one", {
      label: "Sales Team",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "sales_team",
        onDelete: "set_null",
      },
    }),
    salesperson_name: field.raw("text", {
      label: "Salesperson",
    }),
    stage_id: field.raw("many_to_one", {
      label: "Stage",
      relation: {
        targetAppApiName: "crm",
        targetModelApiName: "crm_stage",
        onDelete: "set_null",
      },
    }),
    stage_key: field.raw("select", {
      label: "Pipeline Stage",
      required: true,
      config: {
        defaultValue: "new",
        options: [
          { color: "default", label: "New", value: "new" },
          { color: "info", label: "Qualified", value: "qualified" },
          { color: "warning", label: "Proposition", value: "proposition" },
          { color: "success", label: "Won", value: "won" },
          { color: "destructive", label: "Lost", value: "lost" },
        ],
        widget: "badge",
      },
    }),
    expected_revenue: field.raw("decimal", {
      label: "Expected Revenue",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
      },
    }),
    probability: field.raw("decimal", {
      label: "Probability (%)",
      config: {
        defaultValue: "10.00",
        precision: 5,
        scale: 2,
        widget: "percentage",
      },
    }),
    weighted_revenue: field.raw("decimal", {
      label: "Weighted Revenue",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
        formula: "round(expected_revenue * (probability / 100), 2)",
      },
    }),
    expected_closing: field.raw("date", {
      label: "Expected Closing",
    }),
    priority: field.raw("select", {
      label: "Priority",
      config: {
        defaultValue: "medium",
        options: [
          { color: "secondary", label: "Low", value: "low" },
          { color: "info", label: "Medium", value: "medium" },
          { color: "warning", label: "High", value: "high" },
        ],
        widget: "pills",
      },
    }),
    source_id: field.raw("many_to_one", {
      label: "Source",
      relation: {
        targetAppApiName: "crm",
        targetModelApiName: "crm_source",
        onDelete: "set_null",
      },
    }),
    lost_reason_id: field.raw("many_to_one", {
      label: "Lost Reason",
      relation: {
        targetAppApiName: "crm",
        targetModelApiName: "crm_lost_reason",
        onDelete: "set_null",
      },
    }),
    lost_notes: field.raw("text", {
      label: "Lost Notes",
    }),
    tag_ids: field.raw("many_to_many", {
      label: "Tags",
      relation: {
        targetAppApiName: "crm",
        targetModelApiName: "crm_tag",
        onDelete: "cascade",
      },
      config: {
        widget: "tags",
      },
    }),
    quotation_id: field.raw("many_to_one", {
      label: "Quotation",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "sales_order",
        onDelete: "set_null",
      },
    }),
    description: field.raw("text", {
      label: "Description",
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: [
      "name",
      "lead_type",
      "stage_key",
      "expected_revenue",
      "probability",
      "weighted_revenue",
      "expected_closing",
      "priority",
    ],
    softDelete: true,
    formLayout: {
      headerFields: ["lead_type", "name", "stage_key", "priority"],
      sections: [
        {
          id: "opportunity_details",
          title: "Opportunity Details",
          fields: ["partner_id", "contact_id", "account_id", "contact_name", "email", "phone"],
        },
        {
          id: "revenue_pipeline",
          title: "Pipeline & Revenue",
          fields: [
            "stage_id",
            "expected_revenue",
            "probability",
            "weighted_revenue",
            "expected_closing",
            "tag_ids",
          ],
        },
      ],
      tabs: [
        {
          id: "extra_info",
          title: "Extra Info",
          fields: [
            "sales_team_id",
            "salesperson_name",
            "source_id",
            "quotation_id",
            "lost_reason_id",
            "lost_notes",
          ],
        },
        {
          id: "internal_notes",
          title: "Notes",
          fields: ["description"],
        },
      ],
    },
  },
  indexes: [
    {
      name: "ix_crm_lead_stage_closing",
      fieldApiNames: ["stage_key", "expected_closing"],
      isUnique: false,
    },
    {
      name: "ix_crm_lead_team_stage",
      fieldApiNames: ["sales_team_id", "stage_key"],
      isUnique: false,
    },
  ],
});
