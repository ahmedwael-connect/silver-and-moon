import { defineModel, field } from "@silvermoon/sdk";

export const vendorPricelistModel = defineModel("vendor_pricelist", {
  label: "Vendor Pricelists",
  scope: "company",
  fields: {
    product_id: field.raw("many_to_one", {
      label: "Product",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "restrict",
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
    vendor_id: field.raw("many_to_one", {
      label: "Vendor",
      required: true,
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "restrict",
      },
    }),
    vendor_product_name: field.raw("text", {
      label: "Vendor Product Name",
    }),
    vendor_sku: field.raw("text", {
      label: "Vendor Product Code",
    }),
    min_qty: field.raw("decimal", {
      label: "Min Quantity",
      config: {
        defaultValue: "1.0000",
        precision: 12,
        scale: 4,
      },
    }),
    price: field.raw("decimal", {
      label: "Unit Price",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 14,
        scale: 4,
      },
    }),
    currency_code: field.raw("text", {
      label: "Currency",
      config: {
        defaultValue: "EGP",
      },
    }),
    lead_time_days: field.raw("number", {
      label: "Delivery Lead Time (Days)",
      config: {
        defaultValue: 0,
      },
    }),
    date_start: field.raw("date", {
      label: "Valid From",
    }),
    date_end: field.raw("date", {
      label: "Valid To",
    }),
    sequence: field.raw("number", {
      label: "Priority Sequence",
      config: {
        defaultValue: 10,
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
    displayFieldApiName: "vendor_sku",
    displayTemplate: "{vendor_sku} — {price}",
    defaultColumnApiNames: [
      "vendor_id",
      "product_id",
      "vendor_sku",
      "min_qty",
      "price",
      "currency_code",
      "lead_time_days",
      "is_active",
    ],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_vendor_pricelist_lookup",
      fieldApiNames: ["product_id", "vendor_id", "is_active"],
      isUnique: false,
    },
  ],
});
