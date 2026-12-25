import { resolve } from "node:path";
import {
  PackagePlanResponseSchema,
  type PackagePlanResponse,
  type SmappPackage,
} from "@erp/shared";
import { compileAppDefinition } from "@silvermoon/sdk";
import { loadAppDefinition } from "../loader.js";

export interface ServerConnectionOptions {
  readonly appDir?: string;
  readonly url: string;
  readonly token: string;
  readonly allowDowngrade?: boolean;
  readonly fetchFn?: typeof fetch;
}

export interface DiffResult {
  readonly pkg: SmappPackage;
  readonly plan: PackagePlanResponse;
  readonly summary: string;
}

export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function formatPlanSummary(plan: PackagePlanResponse): string {
  const lines: string[] = [
    `App: ${plan.appApiName} (${plan.appLabel})`,
    `Mode: ${plan.mode} | ${plan.currentVersion ?? "none"} -> ${plan.incomingVersion}`,
    `Models: ${plan.itemCounts.models} | Scripts: ${plan.itemCounts.scripts} | Actions: ${plan.itemCounts.actions} | Sequences: ${plan.itemCounts.sequences}`,
  ];

  if (plan.modelPlans.length > 0) {
    lines.push("Model Plans:");
    for (const mp of plan.modelPlans) {
      lines.push(
        `  - ${mp.modelApiName}: ${mp.action} (+${mp.newFieldCount} new fields, ${mp.stepCount} steps)`,
      );
    }
  }

  if (plan.modelExtensions && plan.modelExtensions.length > 0) {
    lines.push("Model Extensions:");
    for (const ext of plan.modelExtensions) {
      lines.push(
        `  - ${ext.targetAppApiName}.${ext.targetModelApiName}: +${ext.newFieldCount} fields, ${ext.scriptCount} scripts, ${ext.actionCount} actions, ${ext.formLayoutPatchCount} layout patches`,
      );
    }
  }

  if (plan.warnings.length > 0) {
    lines.push("Warnings:");
    for (const w of plan.warnings) {
      lines.push(`  ! [${w.code}] ${w.message}`);
    }
  }

  if (plan.blockers.length > 0) {
    lines.push("Blockers:");
    for (const b of plan.blockers) {
      lines.push(`  X [${b.code}] ${b.message}`);
    }
  } else {
    lines.push("Blockers: none");
  }

  return lines.join("\n");
}

export async function runDiff(options: ServerConnectionOptions): Promise<DiffResult> {
  const dir = resolve(options.appDir ?? process.cwd());
  const appDef = await loadAppDefinition(dir);
  const pkg = compileAppDefinition(appDef);
  const fetchImpl = options.fetchFn ?? fetch;
  const endpoint = `${normalizeServerUrl(options.url)}/meta/packages/plan`;

  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.token}`,
    },
    body: JSON.stringify({
      package: pkg,
      allowDowngrade: options.allowDowngrade ?? false,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Plan request failed (${response.status}): ${errText}`);
  }

  const plan = PackagePlanResponseSchema.parse(await response.json());
  return {
    pkg,
    plan,
    summary: formatPlanSummary(plan),
  };
}
