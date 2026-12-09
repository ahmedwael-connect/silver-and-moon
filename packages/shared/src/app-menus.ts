import { z } from "zod";

export const APP_MENU_KINDS = ["folder", "model", "dashboard", "link"] as const;
export type AppMenuKind = (typeof APP_MENU_KINDS)[number];
export const AppMenuKindSchema = z.enum(APP_MENU_KINDS);

export const MAX_APP_MENU_DEPTH = 3;

/**
 * Rejects dangerous URL schemes (javascript:, data:, vbscript:, etc.) for custom menu links.
 * Allows relative paths starting with "/" (not "//") and http/https URLs.
 */
export function isSafeMenuTargetUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const AppMenuNodeDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  parentId: z.string().nullable(),
  kind: AppMenuKindSchema,
  label: z.string().min(1).max(120),
  labelAr: z.string().max(120).nullable().optional(),
  icon: z.string().max(64).nullable().optional(),
  modelId: z.string().nullable().optional(),
  modelApiName: z.string().nullable().optional(),
  dashboardId: z.string().nullable().optional(),
  targetUrl: z.string().max(1000).nullable().optional(),
  sequence: z.number().int().min(0),
  packageManaged: z.boolean().default(false),
});
export type AppMenuNodeDto = z.infer<typeof AppMenuNodeDtoSchema>;

export interface AppMenuTreeNodeDto {
  id: string;
  appId: string;
  parentId: string | null;
  kind: AppMenuKind;
  label: string;
  labelAr?: string | null;
  icon?: string | null;
  modelId?: string | null;
  modelApiName?: string | null;
  dashboardId?: string | null;
  targetUrl?: string | null;
  sequence: number;
  packageManaged: boolean;
  children: AppMenuTreeNodeDto[];
}

export const AppMenuTreeNodeDtoSchema: z.ZodType<AppMenuTreeNodeDto> = z.lazy(() =>
  AppMenuNodeDtoSchema.extend({
    children: z.array(AppMenuTreeNodeDtoSchema),
  }),
);

export const ReplaceAppMenuNodeInputSchema = z.object({
  id: z.string().trim().min(1).max(120),
  parentId: z.string().trim().min(1).max(120).nullable().default(null),
  kind: AppMenuKindSchema,
  label: z.string().trim().min(1).max(120),
  labelAr: z.string().trim().max(120).nullable().optional(),
  icon: z.string().trim().max(64).nullable().optional(),
  modelId: z.string().trim().min(1).nullable().optional(),
  dashboardId: z.string().trim().min(1).nullable().optional(),
  targetUrl: z.string().trim().max(1000).nullable().optional(),
  sequence: z.number().int().min(0).default(0),
});
export type ReplaceAppMenuNodeInput = z.infer<typeof ReplaceAppMenuNodeInputSchema>;

export interface MenuTreeValidationError {
  code: "APP_MENU_CYCLE" | "APP_MENU_DEPTH_EXCEEDED" | "INVALID_INPUT";
  message: string;
  nodeId?: string;
}

/**
 * Validates flat menu nodes for duplicate IDs, missing parents, cycles, max depth (<= 3),
 * and kind-specific required fields / safe target URLs.
 */
export function validateAppMenuNodes(
  nodes: readonly ReplaceAppMenuNodeInput[],
): MenuTreeValidationError | null {
  const byId = new Map<string, ReplaceAppMenuNodeInput>();
  for (const node of nodes) {
    if (byId.has(node.id)) {
      return {
        code: "INVALID_INPUT",
        message: `Duplicate menu node id "${node.id}"`,
        nodeId: node.id,
      };
    }
    byId.set(node.id, node);
  }

  for (const node of nodes) {
    if (node.parentId !== null && !byId.has(node.parentId)) {
      return {
        code: "INVALID_INPUT",
        message: `Menu node "${node.id}" references unknown parent "${node.parentId}"`,
        nodeId: node.id,
      };
    }

    if (node.kind === "model" && !node.modelId) {
      return {
        code: "INVALID_INPUT",
        message: `Menu node "${node.id}" of kind "model" requires modelId`,
        nodeId: node.id,
      };
    }
    if (node.kind === "dashboard" && !node.dashboardId) {
      return {
        code: "INVALID_INPUT",
        message: `Menu node "${node.id}" of kind "dashboard" requires dashboardId`,
        nodeId: node.id,
      };
    }
    if (node.kind === "link") {
      if (!node.targetUrl || !isSafeMenuTargetUrl(node.targetUrl)) {
        return {
          code: "INVALID_INPUT",
          message: `Menu node "${node.id}" has an invalid or unsafe targetUrl`,
          nodeId: node.id,
        };
      }
    }
  }

  for (const node of nodes) {
    const visited = new Set<string>();
    let current: ReplaceAppMenuNodeInput | undefined = node;
    let depth = 0;

    while (current) {
      if (visited.has(current.id)) {
        return {
          code: "APP_MENU_CYCLE",
          message: `Cycle detected in app menu hierarchy at "${current.id}"`,
          nodeId: current.id,
        };
      }
      visited.add(current.id);
      depth += 1;

      if (depth > MAX_APP_MENU_DEPTH) {
        return {
          code: "APP_MENU_DEPTH_EXCEEDED",
          message: `App menu depth exceeds maximum of ${MAX_APP_MENU_DEPTH} levels`,
          nodeId: node.id,
        };
      }

      if (current.parentId !== null) {
        const parent = byId.get(current.parentId);
        if (parent && parent.kind !== "folder") {
          return {
            code: "INVALID_INPUT",
            message: `Menu parent "${parent.id}" must have kind "folder"`,
            nodeId: node.id,
          };
        }
        current = parent;
      } else {
        current = undefined;
      }
    }
  }

  return null;
}

export const ReplaceAppMenusInputSchema = z
  .object({
    nodes: z.array(ReplaceAppMenuNodeInputSchema).max(500),
  })
  .superRefine((val, ctx) => {
    const err = validateAppMenuNodes(val.nodes);
    if (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err.message,
        path: ["nodes"],
      });
    }
  });
export type ReplaceAppMenusInput = z.infer<typeof ReplaceAppMenusInputSchema>;
