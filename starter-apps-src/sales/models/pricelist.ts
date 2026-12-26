import { defineModel, field } from "@silvermoon/sdk";

export const pricelistModel = defineModel("pricelist", {
  label: "Pricelists",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Pricelist Name",
      required: true,
    }),
    code: field.raw("text", {
      label: "Code",
    }),
    currency_code: field.raw("text", {
      label: "Currency Code",
      config: {
        defaultValue: "EGP",
      },
    }),
    discount_policy: field.raw("select", {
      label: "Discount Policy",
      config: {
        defaultValue: "with_discount",
        options: [
          {
            color: "success",
            label: "Discount Included in Price",
            value: "with_discount",
          },
          {
            color: "info",
            label: "Show Public Price & Discount",
            value: "without_discount",
          },
        ],
        widget: "badge",
      },
    }),
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    item_ids: field.raw("one_to_many", {
      label: "Price Rules",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "pricelist_item",
        onDelete: "cascade",
        inverseFieldApiName: "pricelist_id",
        columns: [
          "applied_on",
          "category_id",
          "product_id",
          "variant_id",
          "min_qty",
          "compute_price",
          "fixed_price",
          "percent_discount",
          "date_start",
          "date_end",
          "sequence",
        ],
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "code", "currency_code", "discount_policy", "is_active"],
    softDelete: true,
  },
});
