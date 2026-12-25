import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  docsSidebar: [
    "intro",
    {
      type: "category",
      label: "Getting Started",
      collapsed: false,
      items: [
        "getting-started/local-setup",
        "getting-started/docker-deploy",
        "getting-started/architecture",
      ],
    },
    {
      type: "category",
      label: "Platform Guide",
      collapsed: false,
      items: [
        "platform/multi-company-security",
        "platform/models-and-relations",
        "platform/form-layouts-and-widgets",
        "platform/launcher-and-views",
        "platform/workflows-and-wizards",
        "platform/dashboards-print-integrations",
        "platform/developer-mode-chatter-actions",
        "platform/menus-and-app-settings",
        "platform/app-gallery-and-db-manager",
        "platform/lunar-workbench-v22",
        "platform/builder-studio-v23",
        "platform/formulas-and-ui-conditions",
        "platform/smart-buttons-and-multi-workflows",
        "platform/o2m-rollups-and-app-dashboards",
        "platform/custom-views-owl",
      ],
    },
    {
      type: "category",
      label: "Scripting v2 & ORM v3",
      collapsed: false,
      items: [
        "scripting/overview",
        "scripting/triggers-and-context",
        "scripting/database-decimal-date",
        "scripting/dynamic-ui-and-libraries",
        "scripting/secrets-and-http",
        "scripting/recipes",
        "scripting/fluent-orm-v3",
        "scripting/version-compatibility",
        "scripting/lunarscript-v4",
      ],
    },
    {
      type: "category",
      label: ".smapp Packaging & Showcase",
      collapsed: false,
      items: [
        "smapp/anatomy",
        "smapp/coding-and-validating",
        "smapp/signing-and-uploading",
        "smapp/electronics-showcase",
      ],
    },
    "ai-skill",
    "changelog",
  ],
};

export default sidebars;
