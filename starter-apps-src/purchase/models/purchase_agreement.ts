import { defineModel, field } from "@silvermoon/sdk";

export const purchaseAgreementModel = defineModel("purchase_agreement", {
  label: "Purchase Agreements",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Agreement Reference",
      config: {
        sequenceName: "purchase_agreement_seq",
        sequenceReadonly: true,
      },
    }),
    agreement_type: field.raw("select", {
      label: "Agreement Type",
      required: true,
      config: {
        defaultValue: "blanket_order",
        options: [
          { color: "info", label: "Blanket Order", value: "blanket_order" },
          { color: "warning", label: "Call for Tender", value: "call_for_tender" },
        ],
        widget: "select",
      },
    }),
    vendor_id: field.raw("many_to_one", {
      label: "Vendor",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "set_null",
      },
    }),
    date_start: field.raw("date", {
      label: "Start Date",
    }),
    date_end: field.raw("date", {
      label: "End Date",
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        defaultValue: "draft",
        options: [
          { color: "default", label: "Draft", value: "draft" },
          { color: "info", label: "Ongoing", value: "ongoing" },
          { color: "success", label: "Closed", value: "closed" },
          { color: "destructive", label: "Cancelled", value: "cancelled" },
        ],
        widget: "badge",
      },
    }),
    currency_code: field.raw("text", {
      label: "Currency",
      config: {
        defaultValue: "EGP",
      },
    }),
    notes: field.raw("text", {
      label: "Terms & Conditions",
    }),
    line_ids: field.raw("one_to_many", {
      label: "Agreement Lines",
      relation: {
        targetAppApiName: "purchase",
        targetModelApiName: "purchase_agreement_line",
        onDelete: "cascade",
        inverseFieldApiName: "agreement_id",
        columns: ["product_id", "variant_id", "uom_id", "qty_target", "qty_ordered", "unit_price"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{name} ({agreement_type})",
    defaultColumnApiNames: [
      "name",
      "agreement_type",
      "vendor_id",
      "date_start",
      "date_end",
      "status",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "purchase",
        modelApiName: "purchase_order",
        filterFieldApiName: "agreement_id",
        label: "RFQs / Orders",
        icon: "file-text",
        accent: "primary",
        position: 1,
      },
    ],
  },
  indexes: [
    {
      name: "ix_purchase_agreement_status",
      fieldApiNames: ["status", "date_end"],
      isUnique: false,
    },
  ],
});
