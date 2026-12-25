import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";

const config: Config = {
  title: "Silver & Moon",
  tagline: "Metadata-Driven ERP Platform, Scripting v2 & Fluent ORM v3",
  favicon: "img/logo.png",

  url: "https://docs.silverandmoon.dev",
  baseUrl: "/",

  onBrokenLinks: "throw",
  markdown: {
    hooks: {
      onBrokenMarkdownLinks: "throw",
    },
  },

  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          routeBasePath: "docs",
          lastVersion: "2.4.0",
          versions: {
            current: {
              label: "Next",
              path: "next",
            },
            "2.4.0": {
              label: "2.4.0 (Latest)",
            },
            "2.3.0": {
              label: "2.3.0",
            },
            "2.2.0": {
              label: "2.2.0",
            },
            "2.0.0": {
              label: "2.0.0",
            },
            "1.5.0": {
              label: "1.5.0",
            },
          },
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  themes: [
    [
      "@easyops-cn/docusaurus-search-local",
      {
        hashed: true,
        indexBlog: false,
        docsRouteBasePath: "/docs",
      },
    ],
  ],

  themeConfig: {
    colorMode: {
      defaultMode: "dark",
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: "Silver & Moon",
      logo: {
        alt: "Silver & Moon Logo",
        src: "img/logo.png",
      },
      items: [
        {
          type: "docSidebar",
          sidebarId: "docsSidebar",
          position: "left",
          label: "Docs",
        },
        {
          to: "/docs/scripting/overview",
          label: "Scripting v2",
          position: "left",
        },
        {
          to: "/docs/smapp/anatomy",
          label: ".smapp Guide",
          position: "left",
        },
        {
          to: "/docs/changelog",
          label: "Changelog",
          position: "left",
        },
        {
          type: "docsVersionDropdown",
          position: "right",
          dropdownActiveClassDisabled: true,
        },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "Documentation",
          items: [
            { label: "Introduction", to: "/docs/intro" },
            { label: "Platform Guide", to: "/docs/platform/multi-company-security" },
            { label: "Scripting v2 Handbook", to: "/docs/scripting/overview" },
          ],
        },
        {
          title: "Packaging & Showcase",
          items: [
            { label: ".smapp Anatomy", to: "/docs/smapp/anatomy" },
            { label: "NovaTech Showcase", to: "/docs/smapp/electronics-showcase" },
            { label: "AI Skill", to: "/docs/ai-skill" },
          ],
        },
        {
          title: "Release",
          items: [{ label: "Changelog (v2.4.0)", to: "/docs/changelog" }],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} Silver & Moon (AGPL-3.0).`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ["bash", "json", "typescript", "sql"],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
