import { defineModel, field } from "@silvermoon/sdk";

export const fiscalPositionModel = defineModel("fiscal_position", {
  label: "Fiscal Positions",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Fiscal Position",
      required: true,
      unique: true,
    }),
    country_code: field.raw("text", {
      label: "Country Code",
    }),
    auto_apply: field.raw("boolean", {
      label: "Auto Apply",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    tax_maps: field.raw("one_to_many", {
      label: "Tax Mappings",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "fiscal_position_tax_map",
        onDelete: "cascade",
        inverseFieldApiName: "fiscal_position_id",
        columns: ["tax_src_id", "tax_dest_id"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
    account_maps: field.raw("one_to_many", {
      label: "Account Mappings",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "fiscal_position_account_map",
        onDelete: "cascade",
        inverseFieldApiName: "fiscal_position_id",
        columns: ["account_src_id", "account_dest_id"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "country_code", "auto_apply", "active"],
    softDelete: true,
  },
});
