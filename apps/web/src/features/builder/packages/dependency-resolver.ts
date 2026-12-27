export interface InstallableAppItem {
  apiName: string;
  label: string;
  version?: string | null;
  dependsOn: readonly string[];
  installed: boolean;
}

export interface ResolvedInstallStep {
  item: InstallableAppItem;
  isTarget: boolean;
  alreadyInstalled: boolean;
}

export interface ResolvedInstallChain {
  steps: ResolvedInstallStep[];
  missingDeps: string[];
  hasCycle: boolean;
}

/**
 * Resolves the exact transitive topological install order for a target app
 * (dependencies first, target last) while safely handling cycles and missing
 * catalog entries.
 */
export function resolveInstallChain(
  targetApiName: string,
  catalog: readonly InstallableAppItem[],
): ResolvedInstallChain {
  const byName = new Map<string, InstallableAppItem>();
  for (const app of catalog) {
    byName.set(app.apiName, app);
  }

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const missingSet = new Set<string>();
  const ordered: InstallableAppItem[] = [];
  let hasCycle = false;

  const visit = (apiName: string): void => {
    if (visited.has(apiName)) {
      return;
    }
    if (visiting.has(apiName)) {
      hasCycle = true;
      return;
    }

    const item = byName.get(apiName);
    if (!item) {
      missingSet.add(apiName);
      return;
    }

    visiting.add(apiName);
    for (const dep of item.dependsOn) {
      if (!byName.has(dep)) {
        missingSet.add(dep);
      } else {
        visit(dep);
      }
    }
    visiting.delete(apiName);
    visited.add(apiName);
    ordered.push(item);
  };

  visit(targetApiName);

  const steps: ResolvedInstallStep[] = ordered.map((item) => ({
    item,
    isTarget: item.apiName === targetApiName,
    alreadyInstalled: item.installed,
  }));

  return {
    steps,
    missingDeps: Array.from(missingSet),
    hasCycle,
  };
}
