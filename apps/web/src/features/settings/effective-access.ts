import type { MetaOverviewResponseDto, PermissionDto } from "@erp/shared";

export interface EffectiveActionSources {
  read: string[];
  create: string[];
  update: string[];
  delete: string[];
}

export interface EffectiveModelAccess {
  modelId: string;
  modelApiName: string;
  modelLabel: string;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  sources: EffectiveActionSources;
}

export interface EffectiveAppAccess {
  appId: string;
  appApiName: string;
  appLabel: string;
  models: EffectiveModelAccess[];
}

export interface EffectiveAccessSummary {
  isAdmin: boolean;
  apps: EffectiveAppAccess[];
}

/**
 * Computes a user's effective per-model permissions across all assigned roles,
 * attributing each granted action to the specific role(s) that grant it.
 */
export function computeEffectiveAccess(
  userRoles: readonly string[],
  overview: MetaOverviewResponseDto,
  allPermissions: readonly PermissionDto[],
): EffectiveAccessSummary {
  if (userRoles.includes("admin")) {
    return {
      isAdmin: true,
      apps: overview.apps.map((app) => ({
        appId: app.id,
        appApiName: app.apiName,
        appLabel: app.label,
        models: app.models.map((m) => ({
          modelId: m.id,
          modelApiName: m.apiName,
          modelLabel: m.label,
          canRead: true,
          canCreate: true,
          canUpdate: true,
          canDelete: true,
          sources: {
            read: ["admin"],
            create: ["admin"],
            update: ["admin"],
            delete: ["admin"],
          },
        })),
      })),
    };
  }

  const roleSet = new Set(userRoles);
  const permsByModel = new Map<string, PermissionDto[]>();
  for (const perm of allPermissions) {
    if (!roleSet.has(perm.role)) continue;
    const list = permsByModel.get(perm.modelId) ?? [];
    list.push(perm);
    permsByModel.set(perm.modelId, list);
  }

  const apps: EffectiveAppAccess[] = overview.apps.map((app) => ({
    appId: app.id,
    appApiName: app.apiName,
    appLabel: app.label,
    models: app.models.map((m) => {
      const entries = permsByModel.get(m.id) ?? [];
      const read: string[] = [];
      const create: string[] = [];
      const update: string[] = [];
      const del: string[] = [];

      for (const entry of entries) {
        if (entry.canRead) read.push(entry.role);
        if (entry.canCreate) create.push(entry.role);
        if (entry.canUpdate) update.push(entry.role);
        if (entry.canDelete) del.push(entry.role);
      }

      read.sort();
      create.sort();
      update.sort();
      del.sort();

      return {
        modelId: m.id,
        modelApiName: m.apiName,
        modelLabel: m.label,
        canRead: read.length > 0,
        canCreate: create.length > 0,
        canUpdate: update.length > 0,
        canDelete: del.length > 0,
        sources: { read, create, update, delete: del },
      };
    }),
  }));

  return { isAdmin: false, apps };
}
