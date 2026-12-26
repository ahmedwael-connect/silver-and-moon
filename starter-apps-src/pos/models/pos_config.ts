import { defineModel, field } from "@silvermoon/sdk";

export const posConfigModel = defineModel("pos_config", {
  label: "POS Configurations",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Register Name",
      required: true,
    }),
    code: field.raw("text", {
      label: "Code",
      required: true,
    }),
    warehouse_id: field.raw("many_to_one", {
      label: "Warehouse",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "warehouse",
        onDelete: "set_null",
      },
    }),
    operation_type_id: field.raw("many_to_one", {
      label: "Operation Type",
      relation: {
        targetAppApiName: "inventory",
        targetModelApiName: "operation_type",
        onDelete: "set_null",
      },
    }),
    journal_id: field.raw("many_to_one", {
      label: "Sales Journal",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "journal",
        onDelete: "set_null",
      },
    }),
    sales_account_id: field.raw("many_to_one", {
      label: "Sales Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    tax_account_id: field.raw("many_to_one", {
      label: "Tax Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    default_partner_id: field.raw("many_to_one", {
      label: "Default Customer",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "set_null",
      },
    }),
    pricelist_id: field.raw("many_to_one", {
      label: "Pricelist",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "pricelist",
        onDelete: "set_null",
      },
    }),
    tax_included: field.raw("boolean", {
      label: "Prices Include Tax",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    receipt_header: field.raw("text", {
      label: "Receipt Header",
    }),
    receipt_footer: field.raw("text", {
      label: "Receipt Footer",
    }),
    payment_method_ids: field.raw("many_to_many", {
      label: "Payment Methods",
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_payment_method",
        onDelete: "cascade",
      },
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
    defaultColumnApiNames: [
      "name",
      "code",
      "warehouse_id",
      "journal_id",
      "tax_included",
      "is_active",
    ],
    softDelete: true,
  },
});
