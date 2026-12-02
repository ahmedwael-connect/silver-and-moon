import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type {
  ParsedCreateWebhookInput,
  RotateWebhookSecretResponse,
  UpdateWebhookInput,
  WebhookDto,
  WebhookEvent,
} from "@erp/shared";
import { WEBHOOK_EVENTS } from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { JobService } from "../jobs/service.js";
import { generateId } from "../metadata/ids.js";
import type { DbExecutor } from "../metadata/repository.js";
import { IntegrationError } from "./errors.js";
import { assertSafeWebhookUrl } from "./ssrf.js";

export interface WebhookHttpRequest {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}

export interface WebhookHttpResponse {
  status: number;
  body?: string;
}

export interface WebhookHttpClient {
  post(req: WebhookHttpRequest): Promise<WebhookHttpResponse>;
}

export class FetchWebhookHttpClient implements WebhookHttpClient {
  async post(req: WebhookHttpRequest): Promise<WebhookHttpResponse> {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      redirect: "manual",
      signal: AbortSignal.timeout(req.timeoutMs),
    });
    const text = await res.text().catch(() => "");
    return { status: res.status, body: text };
  }
}

export function signWebhookPayload(secret: string, timestampSec: number, bodyJson: string): string {
  const hmac = createHmac("sha256", secret)
    .update(`${timestampSec}.${bodyJson}`, "utf8")
    .digest("hex");
  return `t=${timestampSec},v1=${hmac}`;
}

function mapPgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

const VALID_EVENT_SET = new Set<string>(WEBHOOK_EVENTS);

function normalizeEvents(raw: unknown): WebhookEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is WebhookEvent => typeof e === "string" && VALID_EVENT_SET.has(e));
}

function toWebhookDto(row: {
  id: string;
  app_id: string | null;
  model_id: string | null;
  name: string;
  label: string;
  url: string;
  events: unknown;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}): WebhookDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    name: row.name,
    label: row.label,
    url: row.url,
    events: normalizeEvents(row.events),
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class WebhookService {
  constructor(private readonly db: DbClient) {}

  private async validateScopeTargets(appId: string | null, modelId: string | null): Promise<void> {
    if (appId !== null) {
      const app = await this.db
        .selectFrom("_sys_apps")
        .select(["id"])
        .where("id", "=", appId)
        .executeTakeFirst();
      if (!app) {
        throw new IntegrationError("APP_NOT_FOUND", `App "${appId}" not found`);
      }
    }
    if (modelId !== null) {
      const model = await this.db
        .selectFrom("_sys_models")
        .select(["id", "app_id"])
        .where("id", "=", modelId)
        .executeTakeFirst();
      if (!model) {
        throw new IntegrationError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
      }
      if (appId !== null && model.app_id !== appId) {
        throw new IntegrationError(
          "INVALID_INPUT",
          `Model "${modelId}" does not belong to app "${appId}"`,
        );
      }
    }
  }

  async listWebhooks(): Promise<WebhookDto[]> {
    const rows = await this.db
      .selectFrom("_sys_webhooks")
      .select([
        "id",
        "app_id",
        "model_id",
        "name",
        "label",
        "url",
        "events",
        "enabled",
        "revision",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at",
      ])
      .orderBy("created_at", "desc")
      .execute();

    return rows.map(toWebhookDto);
  }

  async createWebhook(
    input: ParsedCreateWebhookInput,
    actor: { actorId: string | null },
  ): Promise<{ webhook: WebhookDto; signingSecret: string }> {
    await assertSafeWebhookUrl(input.url, { resolveDns: false });
    const appId = input.appId ?? null;
    const modelId = input.modelId ?? null;
    await this.validateScopeTargets(appId, modelId);

    const id = generateId();
    const signingSecret = randomBytes(32).toString("hex");
    const events = Array.from(new Set(input.events));

    try {
      const inserted = await this.db
        .insertInto("_sys_webhooks")
        .values({
          id,
          app_id: appId,
          model_id: modelId,
          name: input.name,
          label: input.label,
          url: input.url,
          events: JSON.stringify(events) as unknown as WebhookEvent[],
          signing_secret: signingSecret,
          enabled: input.enabled,
          revision: 1,
          created_by: actor.actorId,
          updated_by: actor.actorId,
        })
        .returning([
          "id",
          "app_id",
          "model_id",
          "name",
          "label",
          "url",
          "events",
          "enabled",
          "revision",
          "created_by",
          "updated_by",
          "created_at",
          "updated_at",
        ])
        .executeTakeFirstOrThrow();

      return {
        webhook: toWebhookDto(inserted),
        signingSecret,
      };
    } catch (err) {
      if (mapPgCode(err) === "23505") {
        throw new IntegrationError(
          "WEBHOOK_NAME_TAKEN",
          `Webhook name "${input.name}" is already in use`,
        );
      }
      throw err;
    }
  }

  async updateWebhook(
    webhookId: string,
    input: UpdateWebhookInput,
    actor: { actorId: string | null },
  ): Promise<WebhookDto> {
    const existing = await this.db
      .selectFrom("_sys_webhooks")
      .selectAll()
      .where("id", "=", webhookId)
      .executeTakeFirst();

    if (!existing) {
      throw new IntegrationError("WEBHOOK_NOT_FOUND", `Webhook "${webhookId}" not found`);
    }
    if (existing.revision !== input.baseRevision) {
      throw new IntegrationError(
        "PLAN_STALE",
        `Webhook "${webhookId}" was modified (expected revision ${input.baseRevision}, got ${existing.revision})`,
      );
    }

    if (input.url !== undefined) {
      await assertSafeWebhookUrl(input.url, { resolveDns: false });
    }

    const nextAppId = input.appId !== undefined ? input.appId : existing.app_id;
    const nextModelId = input.modelId !== undefined ? input.modelId : existing.model_id;
    await this.validateScopeTargets(nextAppId, nextModelId);

    const updated = await this.db
      .updateTable("_sys_webhooks")
      .set({
        app_id: nextAppId,
        model_id: nextModelId,
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.url !== undefined ? { url: input.url } : {}),
        ...(input.events !== undefined
          ? {
              events: JSON.stringify(
                Array.from(new Set(input.events)),
              ) as unknown as WebhookEvent[],
            }
          : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        revision: existing.revision + 1,
        updated_by: actor.actorId,
        updated_at: new Date(),
      })
      .where("id", "=", webhookId)
      .where("revision", "=", input.baseRevision)
      .returning([
        "id",
        "app_id",
        "model_id",
        "name",
        "label",
        "url",
        "events",
        "enabled",
        "revision",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at",
      ])
      .executeTakeFirst();

    if (!updated) {
      throw new IntegrationError("PLAN_STALE", `Webhook "${webhookId}" was concurrently modified`);
    }

    return toWebhookDto(updated);
  }

  async deleteWebhook(webhookId: string): Promise<void> {
    const deleted = await this.db
      .deleteFrom("_sys_webhooks")
      .where("id", "=", webhookId)
      .returning(["id"])
      .executeTakeFirst();

    if (!deleted) {
      throw new IntegrationError("WEBHOOK_NOT_FOUND", `Webhook "${webhookId}" not found`);
    }
  }

  async rotateSecret(
    webhookId: string,
    actor: { actorId: string | null },
  ): Promise<RotateWebhookSecretResponse> {
    const existing = await this.db
      .selectFrom("_sys_webhooks")
      .select(["id", "revision"])
      .where("id", "=", webhookId)
      .executeTakeFirst();

    if (!existing) {
      throw new IntegrationError("WEBHOOK_NOT_FOUND", `Webhook "${webhookId}" not found`);
    }

    const signingSecret = randomBytes(32).toString("hex");
    const updated = await this.db
      .updateTable("_sys_webhooks")
      .set({
        signing_secret: signingSecret,
        revision: existing.revision + 1,
        updated_by: actor.actorId,
        updated_at: new Date(),
      })
      .where("id", "=", webhookId)
      .returning([
        "id",
        "app_id",
        "model_id",
        "name",
        "label",
        "url",
        "events",
        "enabled",
        "revision",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at",
      ])
      .executeTakeFirstOrThrow();

    return {
      webhook: toWebhookDto(updated),
      signingSecret,
    };
  }

  async enqueueTestWebhook(
    webhookId: string,
    actor: { actorId: string | null },
  ): Promise<{ jobId: string }> {
    const existing = await this.db
      .selectFrom("_sys_webhooks")
      .select(["id", "app_id", "url"])
      .where("id", "=", webhookId)
      .executeTakeFirst();

    if (!existing) {
      throw new IntegrationError("WEBHOOK_NOT_FOUND", `Webhook "${webhookId}" not found`);
    }

    await assertSafeWebhookUrl(existing.url, { resolveDns: false });

    const job = await JobService.enqueueJob(this.db, {
      kind: "webhook",
      appId: existing.app_id ?? "_global",
      scriptId: null,
      actorId: actor.actorId,
      runAt: new Date(Date.now() - 1000),
      payload: {
        webhookId: existing.id,
        event: "record.created",
        appApiName: "_test",
        modelApiName: "_test",
        recordId: randomUUID(),
        companyId: null,
        record: { test: true, triggeredBy: actor.actorId },
        timestamp: new Date().toISOString(),
      },
    });

    return { jobId: job.id };
  }
}

export interface EnqueueWebhookEventParams {
  appId: string;
  modelId: string;
  appApiName: string;
  modelApiName: string;
  event: WebhookEvent;
  recordId: string;
  companyId: string | null;
  record: Record<string, unknown>;
  previous?: Record<string, unknown>;
  transition?: { name: string; from: string; to: string };
}

export async function enqueueMatchingWebhooks(
  trx: DbExecutor,
  params: EnqueueWebhookEventParams,
): Promise<number> {
  const candidates = await trx
    .selectFrom("_sys_webhooks")
    .select(["id", "app_id", "model_id", "events"])
    .where("enabled", "=", true)
    .where((eb) => eb.or([eb("app_id", "is", null), eb("app_id", "=", params.appId)]))
    .where((eb) => eb.or([eb("model_id", "is", null), eb("model_id", "=", params.modelId)]))
    .execute();

  const matching = candidates.filter((wh) => normalizeEvents(wh.events).includes(params.event));
  if (matching.length === 0) {
    return 0;
  }

  const timestamp = new Date().toISOString();
  const runAt = new Date(Date.now() - 1000);

  for (const wh of matching) {
    await JobService.enqueueJob(trx, {
      kind: "webhook",
      appId: params.appId,
      scriptId: null,
      companyId: params.companyId,
      runAt,
      payload: {
        webhookId: wh.id,
        event: params.event,
        appApiName: params.appApiName,
        modelApiName: params.modelApiName,
        recordId: params.recordId,
        companyId: params.companyId,
        record: params.record,
        ...(params.previous ? { previous: params.previous } : {}),
        ...(params.transition ? { transition: params.transition } : {}),
        timestamp,
      },
    });
  }

  return matching.length;
}

export async function deliverWebhookJob(
  db: DbClient,
  job: { id: string; payload: Record<string, unknown> },
  httpClient: WebhookHttpClient,
  options: { resolveDns?: boolean } = {},
): Promise<void> {
  const webhookId = typeof job.payload.webhookId === "string" ? job.payload.webhookId : "";
  const event = typeof job.payload.event === "string" ? job.payload.event : "record.created";
  if (!webhookId) {
    throw new Error("Webhook job payload missing webhookId");
  }

  const webhook = await db
    .selectFrom("_sys_webhooks")
    .select(["id", "url", "signing_secret", "enabled"])
    .where("id", "=", webhookId)
    .executeTakeFirst();

  if (!webhook) {
    throw new Error(`Webhook "${webhookId}" not found`);
  }
  if (!webhook.enabled) {
    throw new Error(`Webhook "${webhookId}" is disabled`);
  }

  await assertSafeWebhookUrl(webhook.url, { resolveDns: options.resolveDns ?? true });

  const bodyJson = JSON.stringify({
    deliveryId: job.id,
    ...job.payload,
  });
  const timestampSec = Math.floor(Date.now() / 1000);
  const signature = signWebhookPayload(webhook.signing_secret, timestampSec, bodyJson);

  const response = await httpClient.post({
    url: webhook.url,
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-silvermoon-event": event,
      "x-silvermoon-delivery": job.id,
      "x-silvermoon-signature": signature,
    },
    body: bodyJson,
    timeoutMs: 10_000,
  });

  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Webhook delivery failed with HTTP ${response.status}`);
  }
}
