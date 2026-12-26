import { defineModel, field } from "@silvermoon/sdk";

export const pricelistItemModel = defineModel("pricelist_item", {
  label: "Pricelist Rules",
  scope: "company",
  fields: {
    pricelist_id: field.raw("many_to_one", {
      label: "Pricelist",
      required: true,
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "pricelist",
        onDelete: "cascade",
      },
    }),
    applied_on: field.raw("select", {
      label: "Apply On",
      config: {
        defaultValue: "global",
        options: [
          {
            color: "default",
            label: "All Products",
            value: "global",
          },
          {
            color: "info",
            label: "Category",
            value: "category",
          },
          {
            color: "success",
            label: "Product",
            value: "product",
          },
          {
            color: "warning",
            label: "Variant",
            value: "variant",
          },
        ],
        widget: "badge",
      },
    }),
    category_id: field.raw("many_to_one", {
      label: "Product Category",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_category",
        onDelete: "set_null",
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "set_null",
      },
    }),
    variant_id: field.raw("many_to_one", {
      label: "Product Variant",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_variant",
        onDelete: "set_null",
      },
    }),
    min_qty: field.raw("decimal", {
      label: "Min Quantity",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    compute_price: field.raw("select", {
      label: "Computation",
      config: {
        defaultValue: "fixed",
        options: [
          {
            color: "info",
            label: "Fixed Price",
            value: "fixed",
          },
          {
            color: "success",
            label: "Percentage Discount",
            value: "percentage",
          },
          {
            color: "warning",
            label: "Formula",
            value: "formula",
          },
        ],
        widget: "badge",
      },
    }),
    fixed_price: field.raw("decimal", {
      label: "Fixed Price",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.0000",
        precision: 14,
        scale: 4,
        widget: "currency",
      },
    }),
    percent_discount: field.raw("decimal", {
      label: "Discount (%)",
      config: {
        defaultValue: "0.00",
        precision: 6,
        scale: 2,
        widget: "percentage",
      },
    }),
    price_surcharge: field.raw("decimal", {
      label: "Price Surcharge",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.0000",
        precision: 14,
        scale: 4,
        widget: "currency",
      },
    }),
    date_start: field.raw("date", {
      label: "Start Date",
    }),
    date_end: field.raw("date", {
      label: "End Date",
    }),
    sequence: field.raw("number", {
      label: "Sequence",
      config: {
        defaultValue: 10,
      },
    }),
  },
  settings: {
    displayFieldApiName: "applied_on",
    defaultColumnApiNames: [
      "pricelist_id",
      "applied_on",
      "category_id",
      "product_id",
      "variant_id",
      "min_qty",
      "compute_price",
      "fixed_price",
      "percent_discount",
      "sequence",
    ],
    softDelete: true,
  },
});
