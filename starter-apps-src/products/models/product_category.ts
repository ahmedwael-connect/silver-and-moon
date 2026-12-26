import { defineModel, field } from "@silvermoon/sdk";

export const productCategoryModel = defineModel("product_category", {
  label: "Product Categories",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Category Name",
      required: true,
    }),
    parent_id: field.raw("many_to_one", {
      label: "Parent Category",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_category",
        onDelete: "set_null",
      },
    }),
    complete_name: field.raw("text", {
      label: "Complete Name",
    }),
    costing_method: field.raw("select", {
      label: "Costing Method",
      required: true,
      config: {
        defaultValue: "avco",
        options: [
          {
            label: "Standard Price",
            value: "standard",
            color: "secondary",
          },
          {
            label: "Average Cost (AVCO)",
            value: "avco",
            color: "info",
          },
          {
            label: "First In First Out (FIFO)",
            value: "fifo",
            color: "warning",
          },
        ],
        widget: "badge",
      },
    }),
    valuation_mode: field.raw("select", {
      label: "Inventory Valuation",
      required: true,
      config: {
        defaultValue: "manual",
        options: [
          {
            label: "Manual",
            value: "manual",
            color: "default",
          },
          {
            label: "Automated",
            value: "automated",
            color: "success",
          },
        ],
        widget: "badge",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: [
      "name",
      "parent_id",
      "complete_name",
      "costing_method",
      "valuation_mode",
    ],
    softDelete: true,
  },
});
