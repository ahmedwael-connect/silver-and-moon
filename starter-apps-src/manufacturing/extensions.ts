import { extendModel, field } from "@silvermoon/sdk";

export const productManufacturingExtension = extendModel("products.product", {
  fields: {
    manufacturing_lead_time: field.raw("number", {
      label: "Manufacturing Lead Time (days)",
      config: {
        defaultValue: 0,
      },
    }),
    mrp_produce_delay: field.raw("number", {
      label: "Production Delay (days)",
      config: {
        defaultValue: 0,
      },
    }),
  },
  formLayoutPatches: [
    {
      op: "append_section",
      section: {
        id: "product_manufacturing_settings",
        title: "Manufacturing",
        fields: ["manufacturing_lead_time", "mrp_produce_delay"],
      },
    },
  ],
  statButtons: [
    {
      appApiName: "manufacturing",
      modelApiName: "mrp_bom",
      filterFieldApiName: "product_id",
      label: "Bills of Materials",
      icon: "layers",
      accent: "violet",
      position: 30,
    },
    {
      appApiName: "manufacturing",
      modelApiName: "mrp_production",
      filterFieldApiName: "product_id",
      label: "Manufacturing Orders",
      icon: "wrench",
      accent: "emerald",
      position: 31,
    },
  ],
});

export const extensions = [productManufacturingExtension];
