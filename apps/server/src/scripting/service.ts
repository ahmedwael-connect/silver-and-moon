import {
  type AuthUser,
  type CreateScriptInput,
  type DryRunScriptInput,
  type DryRunScriptResult,
  LATEST_SDK_VERSION,
  PLATFORM_VERSION,
  type ScriptDto,
  type ScriptLogEntryDto,
  type ScriptLogItem,
  type ScriptRunStatus,
  type ScriptTrigger,
  type ScriptVersionDto,
  type UpdateScriptInput,
} from "@erp/shared";
import { CurrencyService } from "../currencies/service.js";
import type { DbClient } from "../db/client.js";
import { generateId } from "../metadata/ids.js";
import { assertPackageItemUnlocked, SEALED_SOURCE_PLACEHOLDER } from "../packages/locks.js";
import { compileScriptSource, type LibraryScriptSource } from "./compiler.js";
import { ScriptError } from "./errors.js";
import { type HostBridgeHandler, runSandboxedScript } from "./runner.js";

function mapPgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export interface ListScriptsQuery {
  appId?: string;
  modelId?: string;
  trigger?: ScriptTrigger;
  enabled?: boolean;
  limit: number;
  offset: number;
  withTotal: boolean;
}

export interface ListScriptLogsQuery {
  limit: number;
  offset: number;
  withTotal: boolean;
}

function toScriptDto(row: {
  id: string;
  app_id: string;
  model_id: string | null;
  name: string;
  label: string;
  trigger: ScriptTrigger;
  watch_fields: string[] | null;
  source_ts: string;
  sealed?: boolean;
  package_managed?: boolean;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}): ScriptDto {
  const isSealed = row.sealed ?? false;
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    name: row.name,
    label: row.label,
    trigger: row.trigger,
    watchFields: Array.isArray(row.watch_fields) ? row.watch_fields : null,
    sourceTs: isSealed ? SEALED_SOURCE_PLACEHOLDER : row.source_ts,
    sealed: isSealed,
    packageManaged: row.package_managed ?? false,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class ScriptService {
  constructor(private readonly db: DbClient) {}

  private async resolveLibraryByName(
    appId: string,
    name: string,
  ): Promise<LibraryScriptSource | null> {
    const row = await this.db
      .selectFrom("_sys_scripts")
      .select(["name", "source_ts"])
      .where("app_id", "=", appId)
      .where("name", "=", name)
      .where("trigger", "=", "library")
      .where("enabled", "=", true)
      .executeTakeFirst();
    if (!row) {
      return null;
    }
    return { name: row.name, sourceTs: row.source_ts };
  }

  async listScripts(query: ListScriptsQuery): Promise<{
    data: ScriptDto[];
    page: { limit: number; offset: number; hasMore: boolean; total?: number };
  }> {
    let baseQuery = this.db
      .selectFrom("_sys_scripts")
      .select([
        "id",
        "app_id",
        "model_id",
        "name",
        "label",
        "trigger",
        "watch_fields",
        "source_ts",
        "sealed",
        "package_managed",
        "enabled",
        "revision",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at",
      ]);

    if (query.appId !== undefined) {
      baseQuery = baseQuery.where("app_id", "=", query.appId);
    }
    if (query.modelId !== undefined) {
      baseQuery = baseQuery.where("model_id", "=", query.modelId);
    }
    if (query.trigger !== undefined) {
      baseQuery = baseQuery.where("trigger", "=", query.trigger);
    }
    if (query.enabled !== undefined) {
      baseQuery = baseQuery.where("enabled", "=", query.enabled);
    }

    const rows = await baseQuery
      .orderBy("created_at", "desc")
      .orderBy("id", "asc")
      .limit(query.limit + 1)
      .offset(query.offset)
      .execute();

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;

    let total: number | undefined;
    if (query.withTotal) {
      let countQuery = this.db
        .selectFrom("_sys_scripts")
        .select((eb) => eb.fn.countAll<number>().as("total"));
      if (query.appId !== undefined) {
        countQuery = countQuery.where("app_id", "=", query.appId);
      }
      if (query.modelId !== undefined) {
        countQuery = countQuery.where("model_id", "=", query.modelId);
      }
      if (query.trigger !== undefined) {
        countQuery = countQuery.where("trigger", "=", query.trigger);
      }
      if (query.enabled !== undefined) {
        countQuery = countQuery.where("enabled", "=", query.enabled);
      }
      const countRow = await countQuery.executeTakeFirstOrThrow();
      total = Number(countRow.total);
    }

    return {
      data: sliced.map(toScriptDto),
      page: {
        limit: query.limit,
        offset: query.offset,
        hasMore,
        ...(total !== undefined ? { total } : {}),
      },
    };
  }

  async getScript(id: string): Promise<ScriptDto> {
    const row = await this.db
      .selectFrom("_sys_scripts")
      .select([
        "id",
        "app_id",
        "model_id",
        "name",
        "label",
        "trigger",
        "watch_fields",
        "source_ts",
        "sealed",
        "package_managed",
        "enabled",
        "revision",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at",
      ])
      .where("id", "=", id)
      .executeTakeFirst();

    if (!row) {
      throw new ScriptError("SCRIPT_NOT_FOUND", `Script "${id}" not found`, 404);
    }
    return toScriptDto(row);
  }

  async createScript(input: CreateScriptInput, actorId: string | null): Promise<ScriptDto> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("id", "=", input.appId)
      .executeTakeFirst();
    if (!app) {
      throw new ScriptError("APP_NOT_FOUND", `App "${input.appId}" not found`, 404);
    }

    if (input.modelId !== undefined && input.modelId !== null) {
      const model = await this.db
        .selectFrom("_sys_models")
        .select(["id", "app_id"])
        .where("id", "=", input.modelId)
        .executeTakeFirst();
      if (!model || model.app_id !== input.appId) {
        throw new ScriptError(
          "MODEL_NOT_FOUND",
          `Model "${input.modelId}" not found in app "${input.appId}"`,
          404,
        );
      }
    }

    const compiledJs = await compileScriptSource(input.sourceTs, {
      trigger: input.trigger,
      selfLibraryName: input.name,
      resolveLibrary: (libName) => this.resolveLibraryByName(input.appId, libName),
    });
    const scriptId = generateId();
    const versionId = generateId();

    try {
      const created = await this.db.transaction().execute(async (trx) => {
        const inserted = await trx
          .insertInto("_sys_scripts")
          .values({
            id: scriptId,
            app_id: input.appId,
            model_id: input.modelId ?? null,
            name: input.name,
            label: input.label,
            trigger: input.trigger,
            watch_fields:
              input.watchFields !== undefined && input.watchFields !== null
                ? (JSON.stringify(input.watchFields) as unknown as string[])
                : null,
            source_ts: input.sourceTs,
            compiled_js: compiledJs,
            enabled: input.enabled ?? true,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .returning([
            "id",
            "app_id",
            "model_id",
            "name",
            "label",
            "trigger",
            "watch_fields",
            "source_ts",
            "sealed",
            "package_managed",
            "enabled",
            "revision",
            "created_by",
            "updated_by",
            "created_at",
            "updated_at",
          ])
          .executeTakeFirstOrThrow();

        await trx
          .insertInto("_sys_script_versions")
          .values({
            id: versionId,
            script_id: scriptId,
            revision: 1,
            source_ts: input.sourceTs,
            compiled_js: compiledJs,
            created_by: actorId,
          })
          .execute();

        return inserted;
      });

      return toScriptDto(created);
    } catch (err) {
      if (mapPgCode(err) === "23505") {
        throw new ScriptError(
          "SCRIPT_NAME_TAKEN",
          `Script "${input.name}" already exists in this app`,
          409,
        );
      }
      throw err;
    }
  }

  async updateScript(
    id: string,
    input: UpdateScriptInput,
    actorId: string | null,
  ): Promise<ScriptDto> {
    const existing = await this.db
      .selectFrom("_sys_scripts")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();

    if (!existing) {
      throw new ScriptError("SCRIPT_NOT_FOUND", `Script "${id}" not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "script");

    if (existing.revision !== input.baseRevision) {
      throw new ScriptError(
        "PLAN_STALE",
        `Script revision mismatch: expected ${input.baseRevision}, found ${existing.revision}`,
        409,
      );
    }

    if (input.modelId !== undefined && input.modelId !== null) {
      const model = await this.db
        .selectFrom("_sys_models")
        .select(["id", "app_id"])
        .where("id", "=", input.modelId)
        .executeTakeFirst();
      if (!model || model.app_id !== existing.app_id) {
        throw new ScriptError(
          "MODEL_NOT_FOUND",
          `Model "${input.modelId}" not found in app "${existing.app_id}"`,
          404,
        );
      }
    }

    const nextTrigger = input.trigger ?? existing.trigger;
    const nextSourceTs = input.sourceTs ?? existing.source_ts;
    const nextCompiledJs =
      input.sourceTs !== undefined || input.trigger !== undefined
        ? await compileScriptSource(nextSourceTs, {
            trigger: nextTrigger,
            selfLibraryName: existing.name,
            resolveLibrary: (libName) => this.resolveLibraryByName(existing.app_id, libName),
          })
        : existing.compiled_js;
    const nextRevision = existing.revision + 1;
    const versionId = generateId();

    const updated = await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .updateTable("_sys_scripts")
        .set({
          label: input.label ?? existing.label,
          trigger: input.trigger ?? existing.trigger,
          model_id: input.modelId !== undefined ? input.modelId : existing.model_id,
          watch_fields:
            input.watchFields !== undefined
              ? input.watchFields === null
                ? null
                : (JSON.stringify(input.watchFields) as unknown as string[])
              : existing.watch_fields === null
                ? null
                : (JSON.stringify(existing.watch_fields) as unknown as string[]),
          source_ts: nextSourceTs,
          compiled_js: nextCompiledJs,
          enabled: input.enabled !== undefined ? input.enabled : existing.enabled,
          revision: nextRevision,
          updated_by: actorId,
          updated_at: new Date(),
        })
        .where("id", "=", id)
        .where("revision", "=", input.baseRevision)
        .returning([
          "id",
          "app_id",
          "model_id",
          "name",
          "label",
          "trigger",
          "watch_fields",
          "source_ts",
          "sealed",
          "package_managed",
          "enabled",
          "revision",
          "created_by",
          "updated_by",
          "created_at",
          "updated_at",
        ])
        .executeTakeFirst();

      if (!row) {
        throw new ScriptError("PLAN_STALE", "Script was modified concurrently", 409);
      }

      await trx
        .insertInto("_sys_script_versions")
        .values({
          id: versionId,
          script_id: id,
          revision: nextRevision,
          source_ts: nextSourceTs,
          compiled_js: nextCompiledJs,
          created_by: actorId,
        })
        .execute();

      // When a library script changes, recompile all same-app scripts importing it inside the same trx
      if (
        (existing.trigger === "library" || nextTrigger === "library") &&
        (input.sourceTs !== undefined || input.trigger !== undefined)
      ) {
        const libImportRe = /(?:from|import)\s+["']lib:([a-z_][a-z0-9_]*)["']/g;
        const extractLibDeps = (src: string): string[] => {
          const deps: string[] = [];
          libImportRe.lastIndex = 0;
          let m: RegExpExecArray | null;
          while ((m = libImportRe.exec(src)) !== null) {
            if (m[1]) deps.push(m[1]);
          }
          return deps;
        };

        const appScripts = await trx
          .selectFrom("_sys_scripts")
          .select([
            "id",
            "name",
            "trigger",
            "source_ts",
            "compiled_js",
            "sealed",
            "enabled",
            "revision",
          ])
          .where("app_id", "=", existing.app_id)
          .where("id", "!=", id)
          .execute();

        const scriptsByName = new Map(appScripts.map((s) => [s.name, s]));
        const reverseDeps = new Map<string, Set<string>>();
        for (const s of appScripts) {
          if (s.sealed) continue;
          for (const depName of extractLibDeps(s.source_ts)) {
            let set = reverseDeps.get(depName);
            if (!set) {
              set = new Set<string>();
              reverseDeps.set(depName, set);
            }
            set.add(s.name);
          }
        }

        // BFS to collect all transitive dependents of the updated library
        const affectedNames = new Set<string>();
        const queue: string[] = [existing.name];
        while (queue.length > 0) {
          const curr = queue.shift();
          if (!curr) continue;
          const dependents = reverseDeps.get(curr);
          if (!dependents) continue;
          for (const dep of dependents) {
            if (!affectedNames.has(dep)) {
              affectedNames.add(dep);
              queue.push(dep);
            }
          }
        }

        // Topologically order affected libraries before non-libraries
        const orderedAffected: Array<(typeof appScripts)[number]> = [];
        const visitedDep = new Set<string>();
        const inStackDep = new Set<string>();
        const visitDep = (name: string): void => {
          if (visitedDep.has(name) || inStackDep.has(name)) return;
          const sc = scriptsByName.get(name);
          if (!sc || !affectedNames.has(name)) return;
          inStackDep.add(name);
          for (const d of extractLibDeps(sc.source_ts)) {
            if (affectedNames.has(d)) visitDep(d);
          }
          inStackDep.delete(name);
          visitedDep.add(name);
          orderedAffected.push(sc);
        };
        for (const name of affectedNames) {
          const sc = scriptsByName.get(name);
          if (sc?.trigger === "library") visitDep(name);
        }
        for (const name of affectedNames) {
          visitDep(name);
        }

        const resolveLibraryInTrx = async (
          libName: string,
        ): Promise<LibraryScriptSource | null> => {
          const libRow = await trx
            .selectFrom("_sys_scripts")
            .select(["name", "source_ts"])
            .where("app_id", "=", existing.app_id)
            .where("name", "=", libName)
            .where("trigger", "=", "library")
            .where("enabled", "=", true)
            .executeTakeFirst();
          return libRow ? { name: libRow.name, sourceTs: libRow.source_ts } : null;
        };

        for (const dep of orderedAffected) {
          const recompiled = await compileScriptSource(dep.source_ts, {
            trigger: dep.trigger,
            selfLibraryName: dep.name,
            resolveLibrary: resolveLibraryInTrx,
          });
          if (recompiled !== dep.compiled_js) {
            await trx
              .updateTable("_sys_scripts")
              .set({
                compiled_js: recompiled,
                updated_by: actorId,
                updated_at: new Date(),
              })
              .where("id", "=", dep.id)
              .execute();
          }
        }
      }

      return row;
    });

    return toScriptDto(updated);
  }

  async deleteScript(id: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "package_managed"])
      .where("id", "=", id)
      .executeTakeFirst();

    if (!existing) {
      throw new ScriptError("SCRIPT_NOT_FOUND", `Script "${id}" not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "script");

    await this.db.deleteFrom("_sys_scripts").where("id", "=", id).execute();
  }

  async listScriptVersions(id: string): Promise<ScriptVersionDto[]> {
    const exists = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "sealed"])
      .where("id", "=", id)
      .executeTakeFirst();
    if (!exists) {
      throw new ScriptError("SCRIPT_NOT_FOUND", `Script "${id}" not found`, 404);
    }

    const rows = await this.db
      .selectFrom("_sys_script_versions")
      .select(["id", "script_id", "revision", "source_ts", "created_by", "created_at"])
      .where("script_id", "=", id)
      .orderBy("revision", "desc")
      .execute();

    return rows.map((r) => ({
      id: r.id,
      scriptId: r.script_id,
      revision: r.revision,
      sourceTs: exists.sealed ? SEALED_SOURCE_PLACEHOLDER : r.source_ts,
      createdBy: r.created_by,
      createdAt: r.created_at.toISOString(),
    }));
  }

  async listScriptLogs(
    id: string,
    query: ListScriptLogsQuery,
  ): Promise<{
    data: ScriptLogEntryDto[];
    page: { limit: number; offset: number; hasMore: boolean; total?: number };
  }> {
    const exists = await this.db
      .selectFrom("_sys_scripts")
      .select(["id"])
      .where("id", "=", id)
      .executeTakeFirst();
    if (!exists) {
      throw new ScriptError("SCRIPT_NOT_FOUND", `Script "${id}" not found`, 404);
    }

    const rows = await this.db
      .selectFrom("_sys_script_logs")
      .selectAll()
      .where("script_id", "=", id)
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .limit(query.limit + 1)
      .offset(query.offset)
      .execute();

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;

    let total: number | undefined;
    if (query.withTotal) {
      const countRow = await this.db
        .selectFrom("_sys_script_logs")
        .select((eb) => eb.fn.countAll<number>().as("total"))
        .where("script_id", "=", id)
        .executeTakeFirstOrThrow();
      total = Number(countRow.total);
    }

    return {
      data: sliced.map((r) => ({
        id: r.id,
        scriptId: r.script_id,
        scriptName: r.script_name,
        revision: r.revision,
        trigger: r.trigger,
        status: r.status,
        durationMs: r.duration_ms,
        userId: r.user_id,
        companyId: r.company_id,
        correlationId: r.correlation_id,
        errorCode: r.error_code,
        errorMessage: r.error_message,
        logs: Array.isArray(r.logs) ? r.logs : [],
        createdAt: r.created_at.toISOString(),
      })),
      page: {
        limit: query.limit,
        offset: query.offset,
        hasMore,
        ...(total !== undefined ? { total } : {}),
      },
    };
  }

  async recordLog(entry: {
    scriptId: string | null;
    scriptName: string;
    revision: number;
    trigger: ScriptTrigger;
    status: ScriptRunStatus;
    durationMs: number;
    userId: string | null;
    companyId: string | null;
    correlationId: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    logs: ScriptLogItem[];
  }): Promise<void> {
    await this.db
      .insertInto("_sys_script_logs")
      .values({
        script_id: entry.scriptId,
        script_name: entry.scriptName,
        revision: entry.revision,
        trigger: entry.trigger,
        status: entry.status,
        duration_ms: entry.durationMs,
        user_id: entry.userId,
        company_id: entry.companyId,
        correlation_id: entry.correlationId,
        error_code: entry.errorCode,
        error_message: entry.errorMessage,
        logs: JSON.stringify(entry.logs) as unknown as ScriptLogItem[],
      })
      .execute();
  }

  async dryRunScript(
    id: string,
    input: DryRunScriptInput,
    actor: AuthUser | null,
    correlationId: string | null,
  ): Promise<DryRunScriptResult> {
    const script = await this.db
      .selectFrom("_sys_scripts")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();

    if (!script) {
      throw new ScriptError("SCRIPT_NOT_FOUND", `Script "${id}" not found`, 404);
    }

    if (script.sealed && input.sourceTs !== undefined) {
      assertPackageItemUnlocked(true, "sealed script");
    }

    const compiledJs =
      !script.sealed && input.sourceTs !== undefined
        ? await compileScriptSource(input.sourceTs, {
            trigger: script.trigger,
            resolveLibrary: (libName) => this.resolveLibraryByName(script.app_id, libName),
          })
        : script.compiled_js;

    const appRow = await this.db
      .selectFrom("_sys_apps")
      .select(["sdk_version"])
      .where("id", "=", script.app_id)
      .executeTakeFirst();
    const effectiveSdkVersion = script.sdk_version ?? appRow?.sdk_version ?? LATEST_SDK_VERSION;

    const companyId = input.companyId ?? null;
    const currencyService = new CurrencyService(this.db);
    const readOnlyHostHandlers: Record<string, HostBridgeHandler> = {
      "currency.base": async (): Promise<string> => {
        if (!companyId) {
          throw new ScriptError("INVALID_INPUT", "currency.base requires an active company", 400);
        }
        return currencyService.getCompanyBaseCurrency(companyId);
      },
      "currency.rate": async (rawArgs): Promise<string> => {
        if (!companyId) {
          throw new ScriptError("INVALID_INPUT", "currency.rate requires an active company", 400);
        }
        const args =
          typeof rawArgs === "object" && rawArgs !== null && !Array.isArray(rawArgs)
            ? (rawArgs as Record<string, unknown>)
            : {};
        const code = typeof args.code === "string" && args.code.length > 0 ? args.code : "";
        if (!code) {
          throw new ScriptError("INVALID_INPUT", 'Expected non-empty string for "code"', 400);
        }
        const date = typeof args.date === "string" && args.date.length > 0 ? args.date : undefined;
        return currencyService.resolveRateToBase(companyId, code, date);
      },
      "currency.convert": async (rawArgs): Promise<unknown> => {
        if (!companyId) {
          throw new ScriptError(
            "INVALID_INPUT",
            "currency.convert requires an active company",
            400,
          );
        }
        const args =
          typeof rawArgs === "object" && rawArgs !== null && !Array.isArray(rawArgs)
            ? (rawArgs as Record<string, unknown>)
            : {};
        const amount =
          typeof args.amount === "string" || typeof args.amount === "number"
            ? String(args.amount)
            : "";
        const from = typeof args.from === "string" && args.from.length > 0 ? args.from : "";
        if (!from) {
          throw new ScriptError("INVALID_INPUT", 'Expected non-empty string for "from"', 400);
        }
        const to = typeof args.to === "string" && args.to.length > 0 ? args.to : undefined;
        const date = typeof args.date === "string" && args.date.length > 0 ? args.date : undefined;
        return currencyService.convert(companyId, {
          amount,
          from,
          ...(to ? { to } : {}),
          ...(date ? { date } : {}),
        });
      },
    };

    const runResult = await runSandboxedScript({
      compiledJs,
      sdkVersion: effectiveSdkVersion,
      platformVersion: PLATFORM_VERSION,
      ...(input.nowIso !== undefined ? { nowIso: input.nowIso } : {}),
      hostHandlers: readOnlyHostHandlers,
      ctx: {
        trigger: script.trigger,
        dryRun: true,
        record: input.record,
        previous: input.previous ?? null,
        user: actor ? { id: actor.id, roles: actor.roles } : null,
        companyId,
      },
    });

    await this.recordLog({
      scriptId: script.id,
      scriptName: script.name,
      revision: script.revision,
      trigger: script.trigger,
      status: runResult.status,
      durationMs: runResult.durationMs,
      userId: actor?.id ?? null,
      companyId: input.companyId ?? null,
      correlationId,
      errorCode: runResult.errorCode,
      errorMessage: runResult.errorMessage,
      logs: runResult.logs,
    });

    return {
      status: runResult.status,
      result: runResult.result,
      logs: runResult.logs,
      durationMs: runResult.durationMs,
      errorCode: runResult.errorCode,
      errorMessage: runResult.errorMessage,
      ...(runResult.fieldErrors ? { fieldErrors: runResult.fieldErrors } : {}),
      ...(runResult.uiEffects && runResult.uiEffects.length > 0
        ? { uiEffects: runResult.uiEffects }
        : {}),
      ...(runResult.fieldOverrides && Object.keys(runResult.fieldOverrides).length > 0
        ? { fieldOverrides: runResult.fieldOverrides }
        : {}),
    };
  }
}
