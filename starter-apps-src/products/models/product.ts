import { defineModel, field } from "@silvermoon/sdk";

export const productModel = defineModel("product", {
  label: "Products",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Product Name",
      required: true,
    }),
    default_code: field.raw("text", {
      label: "Internal Reference (SKU)",
      required: true,
      unique: true,
    }),
    barcode: field.raw("text", {
      label: "Barcode",
      unique: true,
    }),
    product_type: field.raw("select", {
      label: "Product Type",
      required: true,
      config: {
        defaultValue: "storable",
        options: [
          {
            label: "Storable Product",
            value: "storable",
            color: "info",
          },
          {
            label: "Consumable",
            value: "consumable",
            color: "warning",
          },
          {
            label: "Service",
            value: "service",
            color: "success",
          },
        ],
        widget: "badge",
      },
    }),
    category_id: field.raw("many_to_one", {
      label: "Product Category",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_category",
        onDelete: "restrict",
      },
    }),
    uom_id: field.raw("many_to_one", {
      label: "Unit of Measure",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "uom",
        onDelete: "restrict",
      },
    }),
    purchase_uom_id: field.raw("many_to_one", {
      label: "Purchase UoM",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "uom",
        onDelete: "set_null",
      },
    }),
    list_price: field.raw("decimal", {
      label: "Sales Price",
      required: true,
      config: {
        precision: 12,
        scale: 2,
        defaultValue: "0.00",
        widget: "currency",
      },
    }),
    standard_cost: field.raw("decimal", {
      label: "Cost",
      required: true,
      config: {
        precision: 12,
        scale: 2,
        defaultValue: "0.00",
        widget: "currency",
      },
    }),
    can_be_sold: field.raw("boolean", {
      label: "Can be Sold",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    can_be_purchased: field.raw("boolean", {
      label: "Can be Purchased",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    tracking: field.raw("select", {
      label: "Tracking",
      required: true,
      config: {
        defaultValue: "none",
        options: [
          {
            label: "No Tracking",
            value: "none",
            color: "default",
          },
          {
            label: "By Lots",
            value: "lot",
            color: "info",
          },
          {
            label: "By Unique Serial Number",
            value: "serial",
            color: "warning",
          },
        ],
        widget: "badge",
      },
    }),
    weight_kg: field.raw("decimal", {
      label: "Weight (kg)",
      config: {
        precision: 10,
        scale: 3,
      },
    }),
    volume_m3: field.raw("decimal", {
      label: "Volume (m3)",
      config: {
        precision: 10,
        scale: 4,
      },
    }),
    image: field.raw("image", {
      label: "Product Image",
      config: {
        shape: "square",
      },
    }),
    spec_sheet: field.raw("file", {
      label: "Spec Sheet",
    }),
    description: field.raw("text", {
      label: "Description",
    }),
    active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    variants: field.raw("one_to_many", {
      label: "Variants",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_variant",
        onDelete: "cascade",
        inverseFieldApiName: "product_id",
        columns: ["sku", "variant_name", "price_extra", "effective_price", "is_default", "active"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
    packagings: field.raw("one_to_many", {
      label: "Packagings",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_packaging",
        onDelete: "cascade",
        inverseFieldApiName: "product_id",
        columns: ["name", "qty", "barcode", "sales_enabled", "purchase_enabled"],
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
      },
    }),
  },
  formLayout: {
    headerFields: ["image", "name", "default_code", "product_type", "active"],
    tabs: [
      {
        id: "general",
        title: "General",
        fields: [
          "barcode",
          "category_id",
          "uom_id",
          "purchase_uom_id",
          "list_price",
          "can_be_sold",
          "can_be_purchased",
          "spec_sheet",
          "description",
        ],
      },
      {
        id: "variants",
        title: "Variants",
        fields: ["variants"],
      },
      {
        id: "packaging",
        title: "Packaging",
        fields: ["packagings"],
      },
      {
        id: "inventory",
        title: "Inventory",
        fields: ["tracking", "weight_kg", "volume_m3"],
      },
      {
        id: "accounting",
        title: "Accounting",
        fields: ["standard_cost", "category_id"],
      },
    ],
  },
  settings: {
    displayFieldApiName: "name",
    displayTemplate: "[{default_code}] {name}",
    defaultColumnApiNames: [
      "default_code",
      "name",
      "product_type",
      "category_id",
      "uom_id",
      "list_price",
      "standard_cost",
      "active",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "products",
        modelApiName: "product_variant",
        filterFieldApiName: "product_id",
        label: "Variants",
        icon: "layers",
        position: 1,
        hideWhenZero: false,
        metric: "count",
        accent: "primary",
        openSingleDirectly: false,
      },
      {
        appApiName: "products",
        modelApiName: "product_packaging",
        filterFieldApiName: "product_id",
        label: "Packagings",
        icon: "package",
        position: 2,
        hideWhenZero: false,
        metric: "count",
        accent: "amber",
        openSingleDirectly: false,
      },
    ],
    viewConfig: {
      defaultView: "table",
      defaultSortField: "name",
      defaultSortDir: "asc",
      rowDecorations: [
        {
          label: "Inactive product",
          condition: {
            field: "active",
            op: "eq",
            value: false,
          },
          tone: "muted",
          strikethrough: true,
        },
        {
          label: "Service product",
          condition: {
            field: "product_type",
            op: "eq",
            value: "service",
          },
          tone: "info",
        },
      ],
      kanban: {
        groupByField: "product_type",
        cardTitleField: "name",
        cardSubtitleField: "default_code",
        cardFields: ["category_id", "list_price", "uom_id"],
        subtotalField: "list_price",
      },
    },
  },
  indexes: [
    {
      name: "ix_product_type_active",
      fieldApiNames: ["product_type", "active"],
      isUnique: false,
    },
    {
      name: "ix_product_category",
      fieldApiNames: ["category_id"],
      isUnique: false,
    },
  ],
});
