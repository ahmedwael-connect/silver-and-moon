import { defineModel, field } from "@silvermoon/sdk";

export const fiscalPositionAccountMapModel = defineModel("fiscal_position_account_map", {
  label: "Fiscal Position Account Maps",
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
    account_src_id: field.raw("many_to_one", {
      label: "Account on Product",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "restrict",
      },
    }),
    account_dest_id: field.raw("many_to_one", {
      label: "Account to Use Instead",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "restrict",
      },
    }),
  },
  settings: {
    displayFieldApiName: "account_src_id",
    defaultColumnApiNames: ["fiscal_position_id", "account_src_id", "account_dest_id"],
    softDelete: true,
  },
});
