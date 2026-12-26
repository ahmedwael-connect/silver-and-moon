import { extendModel, field } from "@silvermoon/sdk";

export const productPurchaseExtension = extendModel("products.product", {
  fields: {
    purchase_tax_id: field.raw("many_to_one", {
      label: "Vendor Tax",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "tax",
        onDelete: "set_null",
      },
    }),
    purchase_control_policy: field.raw("select", {
      label: "Bill Control Policy",
      config: {
        defaultValue: "received",
        options: [
          { color: "info", label: "On Ordered Quantities", value: "ordered" },
          { color: "success", label: "On Received Quantities", value: "received" },
        ],
        widget: "select",
      },
    }),
    purchase_description: field.raw("text", {
      label: "Purchase Description",
    }),
    purchase_ok: field.raw("boolean", {
      label: "Can be Purchased",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  formLayoutPatches: [
    {
      op: "append_section",
      section: {
        id: "product_purchase_settings",
        title: "Purchase",
        fields: [
          "purchase_ok",
          "purchase_control_policy",
          "purchase_tax_id",
          "purchase_description",
        ],
      },
    },
  ],
  statButtons: [
    {
      appApiName: "purchase",
      modelApiName: "vendor_pricelist",
      filterFieldApiName: "product_id",
      label: "Vendor Pricelists",
      icon: "tags",
      accent: "violet",
      position: 20,
    },
    {
      appApiName: "purchase",
      modelApiName: "purchase_order_line",
      filterFieldApiName: "product_id",
      label: "Purchase Lines",
      icon: "shopping-cart",
      accent: "amber",
      position: 21,
    },
  ],
});

export const extensions = [productPurchaseExtension];
