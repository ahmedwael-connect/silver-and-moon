import { defineModel, field } from "@silvermoon/sdk";

export const partnerBankModel = defineModel("partner_bank", {
  label: "Partner Bank Accounts",
  scope: "company",
  fields: {
    partner_id: field.raw("many_to_one", {
      label: "Partner",
      required: true,
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "cascade",
      },
    }),
    bank_name: field.raw("text", {
      label: "Bank Name",
      required: true,
    }),
    iban: field.raw("text", {
      label: "IBAN",
      required: true,
    }),
    swift_bic: field.raw("text", {
      label: "SWIFT / BIC",
    }),
    currency_code: field.raw("text", {
      label: "Currency",
      config: {
        defaultValue: "EGP",
      },
    }),
    is_default: field.raw("boolean", {
      label: "Default Account",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "bank_name",
    displayTemplate: "{bank_name} — {iban}",
    defaultColumnApiNames: ["partner_id", "bank_name", "iban", "currency_code", "is_default"],
    softDelete: true,
  },
});
