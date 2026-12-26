import { defineModel, field } from "@silvermoon/sdk";

export const uomModel = defineModel("uom", {
  label: "Units of Measure",
  scope: "shared",
  fields: {
    name: field.raw("text", {
      label: "Unit Name",
      required: true,
    }),
    category_id: field.raw("many_to_one", {
      label: "Category",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "uom_category",
        onDelete: "restrict",
      },
    }),
    uom_type: field.raw("select", {
      label: "Type",
      required: true,
      config: {
        defaultValue: "reference",
        options: [
          {
            label: "Reference Unit",
            value: "reference",
            color: "info",
          },
          {
            label: "Bigger than Reference",
            value: "bigger",
            color: "success",
          },
          {
            label: "Smaller than Reference",
            value: "smaller",
            color: "secondary",
          },
        ],
        widget: "badge",
      },
    }),
    ratio: field.raw("decimal", {
      label: "Ratio",
      required: true,
      config: {
        precision: 12,
        scale: 6,
        defaultValue: "1.000000",
      },
    }),
    rounding: field.raw("decimal", {
      label: "Rounding Precision",
      required: true,
      config: {
        precision: 8,
        scale: 4,
        defaultValue: "0.0100",
      },
    }),
    active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "category_id", "uom_type", "ratio", "rounding", "active"],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_uom_category_active",
      fieldApiNames: ["category_id", "active"],
      isUnique: false,
    },
  ],
});
