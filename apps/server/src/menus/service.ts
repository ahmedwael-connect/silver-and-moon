import { randomUUID } from "node:crypto";
import {
  type AppMenuNodeDto,
  type AppMenuTreeNodeDto,
  type ReplaceAppMenuNodeInput,
  ReplaceAppMenuNodeInputSchema,
  validateAppMenuNodes,
} from "@erp/shared";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { MenuError } from "./errors.js";

const RawReplaceBodySchema = z.object({
  nodes: z.array(ReplaceAppMenuNodeInputSchema).max(500),
});

export interface AppMenusResult {
  appId: string;
  nodes: AppMenuNodeDto[];
  tree: AppMenuTreeNodeDto[];
}

export function buildMenuTree(nodes: readonly AppMenuNodeDto[]): AppMenuTreeNodeDto[] {
  const byId = new Map<string, AppMenuTreeNodeDto>();
  for (const node of nodes) {
    byId.set(node.id, {
      ...node,
      children: [],
    });
  }

  const roots: AppMenuTreeNodeDto[] = [];
  for (const node of nodes) {
    const treeNode = byId.get(node.id);
    if (!treeNode) continue;
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId)?.children.push(treeNode);
    } else {
      roots.push(treeNode);
    }
  }

  const sortRecursive = (items: AppMenuTreeNodeDto[]): void => {
    items.sort((a, b) => a.sequence - b.sequence || a.label.localeCompare(b.label));
    for (const item of items) {
      if (item.children.length > 0) {
        sortRecursive(item.children);
      }
    }
  };

  sortRecursive(roots);
  return roots;
}

export class MenuService {
  constructor(private readonly db: DbClient) {}

  async getAppMenus(appId: string): Promise<AppMenusResult> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("id", "=", appId)
      .executeTakeFirst();

    if (!app) {
      throw new MenuError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
    }

    const rows = await this.db
      .selectFrom("_sys_app_menus as mn")
      .leftJoin("_sys_models as m", "m.id", "mn.model_id")
      .select([
        "mn.id",
        "mn.app_id",
        "mn.parent_id",
        "mn.kind",
        "mn.label",
        "mn.label_ar",
        "mn.icon",
        "mn.model_id",
        "m.api_name as model_api_name",
        "mn.dashboard_id",
        "mn.target_url",
        "mn.sequence",
        "mn.package_managed",
      ])
      .where("mn.app_id", "=", appId)
      .orderBy("mn.sequence", "asc")
      .orderBy("mn.created_at", "asc")
      .execute();

    const nodes: AppMenuNodeDto[] = rows.map((r) => ({
      id: r.id,
      appId: r.app_id,
      parentId: r.parent_id,
      kind: r.kind,
      label: r.label,
      labelAr: r.label_ar,
      icon: r.icon,
      modelId: r.model_id,
      modelApiName: r.model_api_name ?? null,
      dashboardId: r.dashboard_id,
      targetUrl: r.target_url,
      sequence: r.sequence,
      packageManaged: r.package_managed,
    }));

    return {
      appId,
      nodes,
      tree: buildMenuTree(nodes),
    };
  }

  async replaceAppMenus(appId: string, rawInput: unknown): Promise<AppMenusResult> {
    const parsed = RawReplaceBodySchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new MenuError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message ?? "Invalid menu payload",
        400,
      );
    }

    const inputNodes = parsed.data.nodes;
    const validationErr = validateAppMenuNodes(inputNodes);
    if (validationErr) {
      throw new MenuError(validationErr.code, validationErr.message, 400);
    }

    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("id", "=", appId)
      .executeTakeFirst();

    if (!app) {
      throw new MenuError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
    }

    const lockedMenu = await this.db
      .selectFrom("_sys_app_menus")
      .select(["id"])
      .where("app_id", "=", appId)
      .where("package_managed", "=", true)
      .limit(1)
      .executeTakeFirst();
    if (lockedMenu) {
      assertPackageItemUnlocked(true, "menu");
    }

    // Validate modelIds belong to this app
    const modelIds = [
      ...new Set(
        inputNodes.filter((n) => n.kind === "model" && n.modelId).map((n) => n.modelId as string),
      ),
    ];
    if (modelIds.length > 0) {
      const foundModels = await this.db
        .selectFrom("_sys_models")
        .select(["id"])
        .where("app_id", "=", appId)
        .where("id", "in", modelIds)
        .where("status", "!=", "archived")
        .execute();
      const foundSet = new Set(foundModels.map((m) => m.id));
      for (const modelId of modelIds) {
        if (!foundSet.has(modelId)) {
          throw new MenuError(
            "MODEL_NOT_FOUND",
            `Model "${modelId}" does not belong to app "${appId}"`,
            400,
          );
        }
      }
    }

    // Validate dashboardIds exist
    const dashboardIds = [
      ...new Set(
        inputNodes
          .filter((n) => n.kind === "dashboard" && n.dashboardId)
          .map((n) => n.dashboardId as string),
      ),
    ];
    if (dashboardIds.length > 0) {
      const foundDashboards = await this.db
        .selectFrom("_sys_dashboards")
        .select(["id"])
        .where("id", "in", dashboardIds)
        .execute();
      const foundSet = new Set(foundDashboards.map((d) => d.id));
      for (const dashId of dashboardIds) {
        if (!foundSet.has(dashId)) {
          throw new MenuError("DASHBOARD_NOT_FOUND", `Dashboard "${dashId}" not found`, 400);
        }
      }
    }

    // Topological sort so parents are inserted before children (FK parent_id -> id)
    const byId = new Map<string, ReplaceAppMenuNodeInput>();
    for (const node of inputNodes) {
      byId.set(node.id, node);
    }
    const ordered: ReplaceAppMenuNodeInput[] = [];
    const visited = new Set<string>();
    const visit = (node: ReplaceAppMenuNodeInput): void => {
      if (visited.has(node.id)) return;
      if (node.parentId) {
        const parent = byId.get(node.parentId);
        if (parent) visit(parent);
      }
      visited.add(node.id);
      ordered.push(node);
    };
    for (const node of inputNodes) {
      visit(node);
    }

    // Assign fresh unique DB IDs to avoid cross-app PK collisions on client-supplied IDs
    const idMap = new Map<string, string>();
    for (const node of ordered) {
      idMap.set(node.id, `mn_${randomUUID().replace(/-/g, "").slice(0, 16)}`);
    }

    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom("_sys_app_menus").where("app_id", "=", appId).execute();

      for (const node of ordered) {
        const dbId = idMap.get(node.id);
        if (!dbId) continue;
        const dbParentId = node.parentId ? (idMap.get(node.parentId) ?? null) : null;
        await trx
          .insertInto("_sys_app_menus")
          .values({
            id: dbId,
            app_id: appId,
            parent_id: dbParentId,
            kind: node.kind,
            label: node.label,
            label_ar: node.labelAr ?? null,
            icon: node.icon ?? null,
            model_id: node.kind === "model" ? (node.modelId ?? null) : null,
            dashboard_id: node.kind === "dashboard" ? (node.dashboardId ?? null) : null,
            target_url: node.kind === "link" ? (node.targetUrl ?? null) : null,
            sequence: node.sequence,
            package_managed: false,
          })
          .execute();
      }
    });

    return this.getAppMenus(appId);
  }
}
