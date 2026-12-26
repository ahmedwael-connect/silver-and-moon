import { menu, permission } from "@silvermoon/sdk";

const MODELS = [
  "uom_category",
  "uom",
  "product_category",
  "product_attribute",
  "product_attribute_value",
  "product",
  "product_variant",
  "product_packaging",
] as const;

export const permissions = MODELS.flatMap((modelApiName) => [
  permission({
    role: "user",
    modelApiName,
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName,
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
]);

export const menus = [
  menu({
    key: "products_catalog_menu",
    label: "Products",
    kind: "model",
    modelApiName: "product",
    icon: "Package",
    position: 1,
  }),
  menu({
    key: "product_variants_menu",
    label: "Variants",
    kind: "model",
    modelApiName: "product_variant",
    icon: "Layers",
    position: 2,
  }),
  menu({
    key: "product_categories_menu",
    label: "Categories",
    kind: "model",
    modelApiName: "product_category",
    icon: "FolderTree",
    position: 3,
  }),
  menu({
    key: "product_attributes_menu",
    label: "Attributes",
    kind: "model",
    modelApiName: "product_attribute",
    icon: "SlidersHorizontal",
    position: 4,
  }),
  menu({
    key: "product_attribute_values_menu",
    label: "Attribute Values",
    kind: "model",
    modelApiName: "product_attribute_value",
    icon: "Tags",
    position: 5,
  }),
  menu({
    key: "product_packagings_menu",
    label: "Packagings",
    kind: "model",
    modelApiName: "product_packaging",
    icon: "Box",
    position: 6,
  }),
  menu({
    key: "uom_menu",
    label: "Units of Measure",
    kind: "model",
    modelApiName: "uom",
    icon: "Ruler",
    position: 7,
  }),
  menu({
    key: "uom_categories_menu",
    label: "UoM Categories",
    kind: "model",
    modelApiName: "uom_category",
    icon: "Scale",
    position: 8,
  }),
];
