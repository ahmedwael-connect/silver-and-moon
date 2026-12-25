import type { SmappField, SmappModelExtension, SmappPackage, SmappScript } from "@erp/shared";

function toCamel(apiName: string): string {
  const parts = apiName.split("_").filter((p) => p.length > 0);
  if (parts.length === 0) return "item";
  return parts.map((p, idx) => (idx === 0 ? p : p.charAt(0).toUpperCase() + p.slice(1))).join("");
}

function escapeTemplateLiteral(source: string): string {
  return source.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
}

function formatJson(value: unknown, indent = 0): string {
  const raw = JSON.stringify(value, null, 2);
  if (indent === 0) return raw;
  const pad = " ".repeat(indent);
  return raw.replace(/\n/g, `\n${pad}`);
}

function formatFieldExpr(f: SmappField): string {
  const opts: Record<string, unknown> = {
    label: f.label,
  };
  if (f.required) opts.required = true;
  if (f.unique) opts.unique = true;
  if (Object.keys(f.config).length > 0) opts.config = f.config;
  if (f.readableRoles !== undefined) opts.readableRoles = f.readableRoles;
  if (f.writableRoles !== undefined) opts.writableRoles = f.writableRoles;
  if (f.relation !== undefined) opts.relation = f.relation;
  return `field.raw(${JSON.stringify(f.type)}, ${formatJson(opts, 4)})`;
}

function formatScriptEntry(s: SmappScript): string {
  const parts: string[] = [
    `    name: ${JSON.stringify(s.name)},`,
    `    label: ${JSON.stringify(s.label)},`,
    `    trigger: ${JSON.stringify(s.trigger)},`,
  ];
  if (s.modelApiName !== undefined) {
    parts.push(`    modelApiName: ${JSON.stringify(s.modelApiName)},`);
  }
  if (s.watchFields !== undefined) {
    parts.push(`    watchFields: ${JSON.stringify(s.watchFields)},`);
  }
  if (s.sdkVersion !== undefined) {
    parts.push(`    sdkVersion: ${JSON.stringify(s.sdkVersion)},`);
  }
  if (s.sealed) {
    parts.push(`    sealed: true,`);
    if (s.compiledJs !== undefined) {
      parts.push(`    compiledJs: \`${escapeTemplateLiteral(s.compiledJs)}\`,`);
    }
  } else if (s.sourceTs !== undefined) {
    parts.push(`    sourceTs: \`${escapeTemplateLiteral(s.sourceTs)}\`,`);
  }
  parts.push(`    enabled: ${JSON.stringify(s.enabled)},`);
  return `  script({\n${parts.join("\n")}\n  })`;
}

function formatExtensionEntry(ext: SmappModelExtension): string {
  const target = `${ext.targetAppApiName}.${ext.targetModelApiName}`;
  const props: string[] = [];

  if (ext.fields && ext.fields.length > 0) {
    const fieldLines = ext.fields.map((f) => `      ${f.apiName}: ${formatFieldExpr(f)},`);
    props.push(`    fields: {\n${fieldLines.join("\n")}\n    },`);
  }
  if (ext.scripts && ext.scripts.length > 0) {
    const sLines = ext.scripts.map((s) => formatScriptEntry(s).replace(/^/gm, "    "));
    props.push(`    scripts: [\n${sLines.join(",\n")},\n    ],`);
  }
  if (ext.actions && ext.actions.length > 0) {
    const actionMap: Record<string, unknown> = {};
    for (const a of ext.actions) {
      actionMap[a.name] = a;
    }
    const entries = Object.entries(actionMap).map(
      ([k, v]) => `      ${JSON.stringify(k)}: action(${formatJson(v, 6)}),`,
    );
    props.push(`    actions: {\n${entries.join("\n")}\n    },`);
  }
  if (ext.formLayoutPatches && ext.formLayoutPatches.length > 0) {
    props.push(`    formLayoutPatches: ${formatJson(ext.formLayoutPatches, 4)},`);
  }
  if (ext.viewDecorations && ext.viewDecorations.length > 0) {
    props.push(`    viewDecorations: ${formatJson(ext.viewDecorations, 4)},`);
  }
  if (ext.statButtons && ext.statButtons.length > 0) {
    props.push(`    statButtons: ${formatJson(ext.statButtons, 4)},`);
  }

  return `  extendModel(${JSON.stringify(target)}, {\n${props.join("\n")}\n  })`;
}

/**
 * Decompiles a `SmappPackage` into a deterministic map of relative file paths
 * to TypeScript SDK source files.
 */
export function decompileSmappToTs(pkg: SmappPackage): Record<string, string> {
  const files: Record<string, string> = {};
  const imports: string[] = [];
  const appProps: string[] = [];

  // Models -> models/<apiName>.ts
  const modelVarNames: string[] = [];
  for (const m of pkg.models) {
    const varName = `${toCamel(m.apiName)}Model`;
    modelVarNames.push(varName);
    const fieldLines = m.fields.map((f) => `    ${f.apiName}: ${formatFieldExpr(f)},`);
    const lines: string[] = [
      `import { defineModel, field } from "@silvermoon/sdk";`,
      ``,
      `export const ${varName} = defineModel(${JSON.stringify(m.apiName)}, {`,
      `  label: ${JSON.stringify(m.label)},`,
      `  scope: ${JSON.stringify(m.scope)},`,
      `  fields: {`,
      ...fieldLines,
      `  },`,
    ];
    if (m.settings && Object.keys(m.settings).length > 0) {
      lines.push(`  settings: ${formatJson(m.settings, 2)},`);
    }
    if (m.indexes && m.indexes.length > 0) {
      lines.push(`  indexes: ${formatJson(m.indexes, 2)},`);
    }
    lines.push(`});`, ``);
    files[`models/${m.apiName}.ts`] = lines.join("\n");
    imports.push(`import { ${varName} } from "./models/${m.apiName}.js";`);
  }

  // Extensions -> extensions.ts
  if (pkg.modelExtensions && pkg.modelExtensions.length > 0) {
    const usedHelpers = new Set<string>(["extendModel"]);
    for (const ext of pkg.modelExtensions) {
      if (ext.fields && ext.fields.length > 0) usedHelpers.add("field");
      if (ext.scripts && ext.scripts.length > 0) usedHelpers.add("script");
      if (ext.actions && ext.actions.length > 0) usedHelpers.add("action");
    }
    files["extensions.ts"] = [
      `import { ${[...usedHelpers].sort().join(", ")} } from "@silvermoon/sdk";`,
      ``,
      `export const extensions = [`,
      pkg.modelExtensions.map(formatExtensionEntry).join(",\n") + ",",
      `];`,
      ``,
    ].join("\n");
    imports.push(`import { extensions } from "./extensions.js";`);
    appProps.push(`  extensions,`);
  }

  // Workflows -> workflows.ts
  if (pkg.workflows.length > 0) {
    files["workflows.ts"] = [
      `import { workflow } from "@silvermoon/sdk";`,
      ``,
      `export const workflows = [`,
      pkg.workflows.map((w) => `  workflow(${formatJson(w, 2)}),`).join("\n"),
      `];`,
      ``,
    ].join("\n");
    imports.push(`import { workflows } from "./workflows.js";`);
    appProps.push(`  workflows,`);
  }

  // Scripts -> scripts.ts
  if (pkg.scripts.length > 0) {
    files["scripts.ts"] = [
      `import { script } from "@silvermoon/sdk";`,
      ``,
      `export const scripts = [`,
      pkg.scripts.map((s) => `${formatScriptEntry(s)},`).join("\n"),
      `];`,
      ``,
    ].join("\n");
    imports.push(`import { scripts } from "./scripts.js";`);
    appProps.push(`  scripts,`);
  }

  // Actions -> actions.ts
  if (pkg.actions.length > 0) {
    files["actions.ts"] = [
      `import { action } from "@silvermoon/sdk";`,
      ``,
      `export const actions = [`,
      pkg.actions.map((a) => `  action(${formatJson(a, 2)}),`).join("\n"),
      `];`,
      ``,
    ].join("\n");
    imports.push(`import { actions } from "./actions.js";`);
    appProps.push(`  actions,`);
  }

  // Menus -> menus.ts
  if (pkg.menus && pkg.menus.length > 0) {
    files["menus.ts"] = [
      `import { menu } from "@silvermoon/sdk";`,
      ``,
      `export const menus = [`,
      pkg.menus.map((m) => `  menu(${formatJson(m, 2)}),`).join("\n"),
      `];`,
      ``,
    ].join("\n");
    imports.push(`import { menus } from "./menus.js";`);
    appProps.push(`  menus,`);
  }

  // Dashboards -> dashboards.ts
  if (pkg.dashboards.length > 0) {
    files["dashboards.ts"] = [
      `import { dashboard } from "@silvermoon/sdk";`,
      ``,
      `export const dashboards = [`,
      pkg.dashboards.map((d) => `  dashboard(${formatJson(d, 2)}),`).join("\n"),
      `];`,
      ``,
    ].join("\n");
    imports.push(`import { dashboards } from "./dashboards.js";`);
    appProps.push(`  dashboards,`);
  }

  // Reports -> reports.ts
  const hasPrint = pkg.printTemplates.length > 0;
  const hasEmail = Boolean(pkg.emailTemplates && pkg.emailTemplates.length > 0);
  if (hasPrint || hasEmail) {
    const reportImports: string[] = [];
    const reportBody: string[] = [];
    if (hasPrint) {
      reportImports.push("printTemplate");
      reportBody.push(
        `export const printTemplates = [`,
        pkg.printTemplates.map((p) => `  printTemplate(${formatJson(p, 2)}),`).join("\n"),
        `];`,
        ``,
      );
      appProps.push(`  printTemplates,`);
    }
    if (hasEmail && pkg.emailTemplates) {
      reportImports.push("emailTemplate");
      reportBody.push(
        `export const emailTemplates = [`,
        pkg.emailTemplates.map((e) => `  emailTemplate(${formatJson(e, 2)}),`).join("\n"),
        `];`,
        ``,
      );
      appProps.push(`  emailTemplates,`);
    }
    files["reports.ts"] = [
      `import { ${reportImports.join(", ")} } from "@silvermoon/sdk";`,
      ``,
      ...reportBody,
    ].join("\n");
    imports.push(
      `import { ${[hasPrint ? "printTemplates" : "", hasEmail ? "emailTemplates" : ""].filter(Boolean).join(", ")} } from "./reports.js";`,
    );
  }

  // Automations -> automations.ts
  if (pkg.automations && pkg.automations.length > 0) {
    files["automations.ts"] = [
      `import { automation } from "@silvermoon/sdk";`,
      ``,
      `export const automations = [`,
      pkg.automations.map((a) => `  automation(${formatJson(a, 2)}),`).join("\n"),
      `];`,
      ``,
    ].join("\n");
    imports.push(`import { automations } from "./automations.js";`);
    appProps.push(`  automations,`);
  }

  // Extra artifacts -> extra.ts
  const extraImports: string[] = [];
  const extraExports: string[] = [];
  const extraBody: string[] = [];

  const pushExtra = <T>(
    helperName: string,
    exportName: string,
    items: readonly T[] | undefined,
  ): void => {
    if (!items || items.length === 0) return;
    extraImports.push(helperName);
    extraExports.push(exportName);
    extraBody.push(
      `export const ${exportName} = [`,
      items.map((item) => `  ${helperName}(${formatJson(item, 2)}),`).join("\n"),
      `];`,
      ``,
    );
    appProps.push(`  ${exportName},`);
  };

  pushExtra("sequence", "sequences", pkg.sequences);
  pushExtra("rule", "rules", pkg.rules);
  pushExtra("recordRule", "recordRules", pkg.recordRules);
  pushExtra("activityType", "activityTypes", pkg.activityTypes);
  pushExtra("wizard", "wizards", pkg.wizards);
  pushExtra("schedule", "schedules", pkg.schedules);
  pushExtra("permission", "permissions", pkg.permissions);
  pushExtra("setting", "settingDefinitions", pkg.settingDefinitions);
  pushExtra("savedView", "savedViews", pkg.savedViews);
  pushExtra("customView", "customViews", pkg.customViews);
  pushExtra("docConversion", "docConversions", pkg.docConversions);

  if (extraExports.length > 0) {
    files["extra.ts"] = [
      `import { ${extraImports.join(", ")} } from "@silvermoon/sdk";`,
      ``,
      ...extraBody,
    ].join("\n");
    imports.push(`import { ${extraExports.join(", ")} } from "./extra.js";`);
  }

  // Root app.ts
  const manifestLines: string[] = [
    `  formatVersion: ${JSON.stringify(pkg.formatVersion)},`,
    `  apiName: ${JSON.stringify(pkg.manifest.apiName)},`,
    `  label: ${JSON.stringify(pkg.manifest.label)},`,
    `  version: ${JSON.stringify(pkg.manifest.version)},`,
  ];
  if (pkg.manifest.sdkVersion !== undefined) {
    manifestLines.push(`  sdkVersion: ${JSON.stringify(pkg.manifest.sdkVersion)},`);
  }
  if (pkg.manifest.minPlatformVersion !== undefined) {
    manifestLines.push(`  minPlatformVersion: ${JSON.stringify(pkg.manifest.minPlatformVersion)},`);
  }
  if (pkg.manifest.category !== undefined) {
    manifestLines.push(`  category: ${JSON.stringify(pkg.manifest.category)},`);
  }
  if (pkg.manifest.description !== undefined) {
    manifestLines.push(`  description: ${JSON.stringify(pkg.manifest.description)},`);
  }
  if (pkg.manifest.author !== undefined) {
    manifestLines.push(`  author: ${JSON.stringify(pkg.manifest.author)},`);
  }
  if (pkg.manifest.iconConfig !== undefined) {
    manifestLines.push(`  iconConfig: ${formatJson(pkg.manifest.iconConfig, 2)},`);
  }
  if (pkg.manifest.defaultDashboardName !== undefined) {
    manifestLines.push(
      `  defaultDashboardName: ${JSON.stringify(pkg.manifest.defaultDashboardName)},`,
    );
  }
  if (pkg.manifest.exportedAt !== undefined) {
    manifestLines.push(`  exportedAt: ${JSON.stringify(pkg.manifest.exportedAt)},`);
  }
  if (pkg.manifest.depends !== undefined) {
    manifestLines.push(`  depends: ${JSON.stringify(pkg.manifest.depends)},`);
  }
  if (pkg.manifest.dependencies.length > 0) {
    manifestLines.push(`  dependencies: ${formatJson(pkg.manifest.dependencies, 2)},`);
  }

  const modelsProp =
    modelVarNames.length > 0 ? `  models: [${modelVarNames.join(", ")}],` : `  models: [],`;

  files["app.ts"] = [
    `import { defineApp } from "@silvermoon/sdk";`,
    ...imports,
    ``,
    `export default defineApp({`,
    ...manifestLines,
    modelsProp,
    ...appProps,
    `});`,
    ``,
  ].join("\n");

  return files;
}
