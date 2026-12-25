import { defineModel, field } from "@silvermoon/sdk";

export const productModel = defineModel("product", {
  label: "Products",
  scope: "company",
  fields: {
    sku: field.raw("text", {
      label: "SKU",
      required: true,
      unique: true,
    }),
    name: field.raw("text", {
      label: "Product Name",
      required: true,
    }),
    category: field.raw("select", {
      label: "Category",
      config: {
        options: [
          {
            label: "Software",
            value: "software",
          },
          {
            label: "Hardware",
            value: "hardware",
          },
          {
            label: "Services",
            value: "services",
          },
          {
            label: "Support",
            value: "support",
          },
          {
            label: "Other",
            value: "other",
          },
        ],
      },
    }),
    unit_price: field.raw("decimal", {
      label: "Unit Price",
      required: true,
      config: {
        currencyCode: "EGP",
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
    tax_rate: field.raw("decimal", {
      label: "Tax Rate (%)",
      config: {
        defaultValue: "14.00",
        precision: 5,
        scale: 2,
        widget: "percentage",
      },
    }),
    in_stock: field.raw("boolean", {
      label: "In Stock",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    thumbnail: field.raw("image", {
      label: "Product Image",
      config: {
        shape: "square",
      },
    }),
    spec_sheet: field.raw("file", {
      label: "Spec Sheet",
    }),
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "{sku} — {name}",
    defaultColumnApiNames: ["sku", "name", "category", "unit_price", "tax_rate", "in_stock"],
    softDelete: true,
    statButtons: [
      {
        appApiName: "sales",
        modelApiName: "sales_order",
        filterFieldApiName: "product_id",
        label: "Active Orders",
        icon: "shopping-cart",
        position: 1,
        domain: {
          field: "status",
          op: "ne",
          value: "cancelled",
        },
        hideWhenZero: false,
        metric: "sum",
        metricField: "total",
        metricFormat: "currency",
        accent: "emerald",
        openSingleDirectly: false,
      },
    ],
  },
});
