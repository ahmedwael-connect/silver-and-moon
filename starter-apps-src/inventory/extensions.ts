import { extendModel, field } from "@silvermoon/sdk";

export const productInventoryExtension = extendModel("products.product", {
  fields: {
    valuation_method: field.raw("select", {
      label: "Costing Method",
      config: {
        defaultValue: "avco",
        options: [
          { color: "default", label: "Standard Price", value: "standard" },
          { color: "info", label: "Average Cost (AVCO)", value: "avco" },
          { color: "success", label: "First In First Out (FIFO)", value: "fifo" },
        ],
        widget: "select",
      },
    }),
    tracking_mode: field.raw("select", {
      label: "Tracking",
      config: {
        defaultValue: "none",
        options: [
          { color: "default", label: "No Tracking", value: "none" },
          { color: "info", label: "By Lots", value: "lot" },
          { color: "warning", label: "By Unique Serial Number", value: "serial" },
        ],
        widget: "select",
      },
    }),
    responsible_name: field.raw("text", {
      label: "Inventory Responsible",
    }),
    reordering_min_qty: field.raw("decimal", {
      label: "Reordering Min Qty",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    reordering_max_qty: field.raw("decimal", {
      label: "Reordering Max Qty",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
  },
  formLayoutPatches: [
    {
      op: "append_section",
      section: {
        id: "product_inventory_settings",
        title: "Inventory",
        fields: [
          "valuation_method",
          "tracking_mode",
          "responsible_name",
          "reordering_min_qty",
          "reordering_max_qty",
        ],
      },
    },
  ],
  statButtons: [
    {
      appApiName: "inventory",
      modelApiName: "stock_quant",
      filterFieldApiName: "product_id",
      label: "On Hand",
      icon: "boxes",
      accent: "emerald",
      position: 10,
    },
    {
      appApiName: "inventory",
      modelApiName: "stock_move",
      filterFieldApiName: "catalog_product_id",
      label: "Stock Moves",
      icon: "arrow-left-right",
      accent: "primary",
      position: 11,
    },
  ],
});

export const extensions = [productInventoryExtension];
