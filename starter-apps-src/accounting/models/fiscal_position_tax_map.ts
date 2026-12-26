import { defineModel, field } from "@silvermoon/sdk";

export const fiscalPositionTaxMapModel = defineModel("fiscal_position_tax_map", {
  label: "Fiscal Position Tax Maps",
  scope: "company",
  fields: {
    fiscal_position_id: field.raw("many_to_one", {
      label: "Fiscal Position",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "fiscal_position",
        onDelete: "cascade",
      },
    }),
    tax_src_id: field.raw("many_to_one", {
      label: "Tax on Product",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "tax",
        onDelete: "restrict",
      },
    }),
    tax_dest_id: field.raw("many_to_one", {
      label: "Tax to Apply",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "tax",
        onDelete: "set_null",
      },
    }),
  },
  settings: {
    displayFieldApiName: "tax_src_id",
    defaultColumnApiNames: ["fiscal_position_id", "tax_src_id", "tax_dest_id"],
    softDelete: true,
  },
});
