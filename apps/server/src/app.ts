import path from "node:path";
import fastifyCookie from "@fastify/cookie";
import fastifyMultipart from "@fastify/multipart";
import { DEFAULT_ATTACHMENT_MAX_BYTES, EXACT_API_ROUTES, type ErrorResponse } from "@erp/shared";
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import { ZodError } from "zod";
import { CompanyService } from "./auth/companies.js";
import { createCsrfPreHandler } from "./auth/csrf.js";
import { AuthError } from "./auth/errors.js";
import { AuthEventLogger } from "./auth/events.js";
import { AuthLoginService } from "./auth/login.js";
import {
  DEFAULT_SCRYPT_MAX_CONCURRENT,
  DEFAULT_SCRYPT_N,
  DEFAULT_SCRYPT_QUEUE_TIMEOUT_MS,
  PasswordHashLimiter,
} from "./auth/password.js";
import { CompositeAuthProvider, SessionAuthProvider } from "./auth/provider.js";
import { SessionService } from "./auth/sessions.js";
import {
  type AuthProvider,
  createAuthPreHandler,
  DevTokenAuthProvider,
  requireAnyRole,
  requireRole,
} from "./auth/stub.js";
import { LoginThrottleService } from "./auth/throttle.js";
import { UserService } from "./auth/users.js";
import type { DevUserConfig } from "./config.js";
import { ActionError } from "./actions/errors.js";
import { AttachmentError } from "./attachments/errors.js";
import type { MalwareScanner } from "./attachments/scanner.js";
import { AttachmentService } from "./attachments/service.js";
import { type AttachmentStorage, createAttachmentStorage } from "./attachments/storage.js";
import { ChatterError } from "./chatter/errors.js";
import { registerChatterRoutes } from "./routes/chatter.js";
import { MenuError } from "./menus/errors.js";
import { registerMenuRoutes } from "./routes/menus.js";
import { registerModelExtensionRoutes } from "./routes/model-extensions.js";
import { AppSettingError } from "./settings/errors.js";
import { registerAppSettingsRoutes } from "./routes/app-settings.js";
import { DataError } from "./data/errors.js";
import { ModelRuntimeCache } from "./data/runtime.js";
import type { DbClient } from "./db/client.js";
import { DbManagerError } from "./db/errors.js";
import { DbManagerService } from "./db/manager.js";
import {
  createRoutableDataDbClient,
  createRoutableDbClient,
  DbPoolRegistry,
  isValidTenantDbName,
  resolveSubdomainDbName,
} from "./db/pool-registry.js";
import { registerDbManagerRoutes } from "./routes/db-manager.js";
import { MetadataError } from "./metadata/errors.js";
import { PackageError } from "./packages/errors.js";
import { registerPackageRoutes } from "./routes/packages.js";
import { registerCompatRoutes } from "./routes/compat.js";
import { registerGalleryRoutes } from "./routes/gallery.js";
import { RuleError } from "./rules/errors.js";
import { ScriptError } from "./scripting/errors.js";
import { SequenceError } from "./sequences/errors.js";
import { WizardError } from "./wizards/errors.js";
import { WorkflowError } from "./workflows/errors.js";
import { JobError } from "./jobs/errors.js";
import { JobService } from "./jobs/service.js";
import { JobWorker } from "./jobs/worker.js";
import { NotificationError } from "./notifications/errors.js";
import { createMailer, type Mailer, type SmtpConfig } from "./notifications/mailer.js";
import { NotificationService } from "./notifications/service.js";
import { registerAdminCompanyRoutes } from "./routes/admin-companies.js";
import { registerAdminRolesLogsRoutes } from "./routes/admin-roles-logs.js";
import { registerAdminUserRoutes } from "./routes/admin-users.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerCatalogRoutes } from "./routes/catalog.js";
import { registerDataRoutes } from "./routes/data.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerMeRoutes } from "./routes/me.js";
import { registerMetaRoutes } from "./routes/meta.js";
import { registerPermissionRoutes } from "./routes/permissions.js";
import { registerRecordRuleRoutes } from "./routes/record-rules.js";
import { registerActionRoutes } from "./routes/actions.js";
import { registerRuleRoutes } from "./routes/rules.js";
import { registerScriptRoutes } from "./routes/scripts.js";
import { registerSequenceRoutes } from "./routes/sequences.js";
import { registerWizardRoutes } from "./routes/wizards.js";
import { registerWorkflowRoutes } from "./routes/workflows.js";
import { registerJobRoutes } from "./routes/jobs.js";
import { registerNotificationRoutes } from "./routes/notifications.js";
import { registerAttachmentRoutes } from "./routes/attachments.js";
import { EmailTemplateError } from "./email/errors.js";
import { EmailTemplateService } from "./email/service.js";
import { PrintTemplateError } from "./print/errors.js";
import { ChromiumPdfRenderer, type PdfRenderer } from "./print/pdf.js";
import { PrintTemplateService } from "./print/service.js";
import { registerEmailTemplateRoutes } from "./routes/email-templates.js";
import { registerPrintTemplateRoutes } from "./routes/print-templates.js";
import { PortalLinkError } from "./portal/errors.js";
import { PortalLinkService } from "./portal/service.js";
import { registerPortalRoutes } from "./routes/portal.js";
import { WorkflowExecutor } from "./workflows/executor.js";
import { DashboardError } from "./dashboards/errors.js";
import { DashboardService } from "./dashboards/service.js";
import { CustomViewError } from "./custom-views/errors.js";
import { CustomViewService } from "./custom-views/service.js";
import { CurrencyError } from "./currencies/errors.js";
import { CurrencyService } from "./currencies/service.js";
import { LedgerService } from "./ledger/service.js";
import { AutomationError } from "./automations/errors.js";
import { AutomationService } from "./automations/service.js";
import { DocConversionError } from "./doc-conversions/errors.js";
import { DocConversionService } from "./doc-conversions/service.js";
import { ApiKeyService } from "./integrations/api-keys.js";
import { IntegrationError } from "./integrations/errors.js";
import { WebhookService, type WebhookHttpClient } from "./integrations/webhooks.js";
import { registerDashboardRoutes } from "./routes/dashboards.js";
import { registerCustomViewRoutes } from "./routes/custom-views.js";
import { registerCurrencyRoutes } from "./routes/currencies.js";
import { registerLedgerRoutes } from "./routes/ledger.js";
import { registerAutomationRoutes } from "./routes/automations.js";
import { registerDocConversionRoutes } from "./routes/doc-conversions.js";
import { registerIntegrationRoutes } from "./routes/integrations.js";
import type { HttpFetchTransport } from "./scripting/sdk-handlers.js";
import { AppSecretsService } from "./scripting/secrets.js";
import {
  closeDefaultScriptWorkerPool,
  ScriptWorkerPool,
  setDefaultScriptWorkerPool,
} from "./scripting/worker-pool.js";

export interface BuildAppOptions {
  db: DbClient;
  dataDb?: DbClient;
  logLevel?: string;
  logStream?: NodeJS.WritableStream;
  devApiToken?: string;
  devUsers?: DevUserConfig[];
  enableDevAuth?: boolean;
  appOrigin?: string;
  cookieSecure?: boolean;
  scryptN?: number;
  trustProxy?: boolean;
  scryptMaxConcurrent?: number;
  scryptQueueTimeoutMs?: number;
  sessionIdleHours?: number;
  sessionAbsoluteDays?: number;
  loginMaxFailures?: number;
  loginWindowMinutes?: number;
  loginLockMinutes?: number;
  loginIpMaxAttempts?: number;
  loginIpWindowMinutes?: number;
  scriptWorkerPoolSize?: number;
  passwordHashLimiter?: PasswordHashLimiter;
  authProvider?: AuthProvider;
  sessionService?: SessionService;
  throttleService?: LoginThrottleService;
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
  jobWorkerEnabled?: boolean;
  jobPollIntervalMs?: number;
  jobLeaseTimeoutMs?: number;
  smtp?: Partial<SmtpConfig>;
  mailer?: Mailer;
  attachmentStorage?: AttachmentStorage;
  attachmentLocalDir?: string;
  attachmentMaxBytes?: number;
  attachmentAllowedMimes?: readonly string[];
  attachmentScanner?: MalwareScanner;
  pdfRenderer?: PdfRenderer;
  webhookHttpClient?: WebhookHttpClient;
  appSecretsKey?: string;
  httpFetchTransport?: HttpFetchTransport;
  appsPaths?: string[];
  silvermoonConfigFile?: string;
  includeBundledStarters?: boolean;
  databaseUrl?: string;
  dataDatabaseUrl?: string;
  dbManagerEnabled?: boolean;
  dbMasterPassword?: string;
  dbAdminUrl?: string;
  dbFilter?: string;
  dbSubdomainRouting?: boolean;
  dbPoolMaxTenants?: number;
  poolRegistry?: DbPoolRegistry;
}

const LOG_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "*.password",
  "*.currentPassword",
  "*.newPassword",
  "*.masterPassword",
  "*.adminPassword",
  "password",
  "currentPassword",
  "newPassword",
  "masterPassword",
  "adminPassword",
];

const registeredPrefixesByApp = new WeakMap<FastifyInstance, Set<string>>();

export function getRegisteredRoutePrefixes(app: FastifyInstance): Set<string> {
  return registeredPrefixesByApp.get(app) ?? new Set<string>();
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const loggerOptions: FastifyServerOptions["logger"] = {
    level: options.logLevel ?? "info",
    redact: {
      paths: LOG_REDACT_PATHS,
      censor: "[REDACTED]",
    },
    ...(options.logStream ? { stream: options.logStream } : {}),
  };

  const app = Fastify({
    logger: loggerOptions,
    requestIdHeader: "x-request-id",
    trustProxy: options.trustProxy ?? false,
  });

  const routePrefixes = new Set<string>();
  registeredPrefixesByApp.set(app, routePrefixes);
  app.addHook("onRoute", (routeOptions) => {
    if ((EXACT_API_ROUTES as readonly string[]).includes(routeOptions.url)) {
      routePrefixes.add(routeOptions.url);
      return;
    }
    const firstSeg = routeOptions.url.split("/").filter(Boolean)[0];
    if (firstSeg) {
      routePrefixes.add(`/${firstSeg}`);
    }
  });

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (!reply.getHeader("content-security-policy")) {
      reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    }
    return payload;
  });

  const attachmentMaxBytes =
    options.attachmentMaxBytes ??
    (process.env.ATTACHMENT_MAX_BYTES !== undefined && Number(process.env.ATTACHMENT_MAX_BYTES) > 0
      ? Number(process.env.ATTACHMENT_MAX_BYTES)
      : DEFAULT_ATTACHMENT_MAX_BYTES);

  await app.register(fastifyCookie);

  const scryptN =
    options.scryptN ??
    (process.env.SCRYPT_N !== undefined ? Number(process.env.SCRYPT_N) : DEFAULT_SCRYPT_N);
  const baseDatabaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  const baseDataDatabaseUrl = options.dataDatabaseUrl ?? process.env.DATABASE_APP_URL;
  const maxTenantsRaw =
    options.dbPoolMaxTenants ??
    (process.env.DB_POOL_MAX_TENANTS !== undefined ? Number(process.env.DB_POOL_MAX_TENANTS) : 16);
  const poolRegistry =
    options.poolRegistry ??
    new DbPoolRegistry({
      defaultDb: options.db,
      ...(options.dataDb ? { defaultDataDb: options.dataDb } : {}),
      ...(baseDatabaseUrl ? { baseDatabaseUrl } : {}),
      ...(baseDataDatabaseUrl ? { baseDataDatabaseUrl } : {}),
      maxTenants: Number.isSafeInteger(maxTenantsRaw) && maxTenantsRaw > 0 ? maxTenantsRaw : 16,
    });
  const routableDb = createRoutableDbClient(options.db, poolRegistry);
  const routableDataDb = options.dataDb
    ? createRoutableDataDbClient(options.dataDb, poolRegistry)
    : undefined;
  const subdomainRouting =
    options.dbSubdomainRouting ?? process.env.DB_SUBDOMAIN_ROUTING === "true";

  const attachmentStorage =
    options.attachmentStorage ??
    createAttachmentStorage({
      driver: process.env.STORAGE_DRIVER === "s3" ? "s3" : "local",
      localDir: options.attachmentLocalDir ?? process.env.STORAGE_LOCAL_DIR ?? "./data/attachments",
      ...(process.env.S3_BUCKET
        ? {
            s3: {
              bucket: process.env.S3_BUCKET,
              region: process.env.S3_REGION ?? "us-east-1",
              ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT } : {}),
              ...(process.env.S3_ACCESS_KEY_ID
                ? { accessKeyId: process.env.S3_ACCESS_KEY_ID }
                : {}),
              ...(process.env.S3_SECRET_ACCESS_KEY
                ? { secretAccessKey: process.env.S3_SECRET_ACCESS_KEY }
                : {}),
              forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
            },
          }
        : {}),
    });

  if (options.scriptWorkerPoolSize !== undefined) {
    await closeDefaultScriptWorkerPool();
    setDefaultScriptWorkerPool(new ScriptWorkerPool({ size: options.scriptWorkerPoolSize }));
  }

  const dbManagerEnabled = options.dbManagerEnabled ?? process.env.DB_MANAGER_ENABLED === "true";
  const dbMasterPassword = options.dbMasterPassword ?? process.env.DB_MASTER_PASSWORD;
  const dbAdminUrl = options.dbAdminUrl ?? process.env.DB_ADMIN_URL;
  const dbFilter = options.dbFilter ?? process.env.DB_FILTER;
  const dbManager = new DbManagerService({
    poolRegistry,
    enabled: dbManagerEnabled,
    ...(dbMasterPassword ? { masterPassword: dbMasterPassword } : {}),
    ...(dbAdminUrl ? { adminUrl: dbAdminUrl } : {}),
    ...(baseDatabaseUrl ? { baseDatabaseUrl } : {}),
    ...(dbFilter ? { dbFilter } : {}),
    scryptN,
    attachmentStorage,
  });

  app.addHook("onRequest", (request, _reply, done) => {
    let candidateDb: string | null = null;
    if (poolRegistry.hasBaseDatabaseUrl()) {
      if (subdomainRouting) {
        const sub = resolveSubdomainDbName(request.headers.host);
        if (sub) {
          candidateDb = sub;
        }
      }
      if (!candidateDb) {
        const cookieDb = request.cookies?.sm_db;
        if (typeof cookieDb === "string" && isValidTenantDbName(cookieDb)) {
          candidateDb = cookieDb;
        }
      }
    }
    if (!candidateDb || candidateDb === poolRegistry.defaultDbName) {
      poolRegistry.runWithDb(poolRegistry.defaultDbName, done);
      return;
    }
    dbManager
      .isVisibleDatabase(candidateDb)
      .then(async (visible) => {
        const resolvedDb = visible ? candidateDb : poolRegistry.defaultDbName;
        if (resolvedDb !== poolRegistry.defaultDbName) {
          await poolRegistry.ensureMigrated(resolvedDb);
        }
        poolRegistry.runWithDb(resolvedDb, done);
      })
      .catch(done);
  });
  await app.register(fastifyMultipart, {
    limits: {
      fileSize: attachmentMaxBytes + 1,
      files: 1,
    },
  });
  app.addContentTypeParser("text/csv", { parseAs: "string" }, (_request, body, done) => {
    done(null, body);
  });

  app.setErrorHandler(
    (
      error:
        | FastifyError
        | MetadataError
        | DataError
        | AuthError
        | ScriptError
        | RuleError
        | ActionError
        | ChatterError
        | MenuError
        | AppSettingError
        | WizardError
        | WorkflowError
        | JobError
        | EmailTemplateError
        | PrintTemplateError
        | PortalLinkError
        | DashboardError
        | DocConversionError
        | AutomationError
        | IntegrationError
        | PackageError
        | DbManagerError
        | ZodError,
      request,
      reply,
    ) => {
      reply.header("x-request-id", request.id);
      if (error instanceof EmailTemplateError) {
        return reply.status(error.statusCode).send({
          error: { code: error.code, message: error.message },
        });
      }
      if (error instanceof PrintTemplateError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof PortalLinkError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof DocConversionError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof AutomationError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof DashboardError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof CustomViewError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof IntegrationError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof PackageError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof AttachmentError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if ("code" in error && error.code === "FST_REQ_FILE_TOO_LARGE") {
        const body: ErrorResponse = {
          error: {
            code: "ATTACHMENT_TOO_LARGE",
            message: `Attachment exceeds maximum allowed size of ${attachmentMaxBytes} bytes`,
          },
        };
        return reply.status(413).send(body);
      }
      if (error instanceof NotificationError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof JobError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof WorkflowError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof SequenceError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof WizardError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof ActionError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof ChatterError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof MenuError || error instanceof AppSettingError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof RuleError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof ScriptError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof DbManagerError) {
        if (error.retryAfterSeconds !== undefined) {
          reply.header("Retry-After", String(error.retryAfterSeconds));
        }
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof CurrencyError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }
      if (error instanceof AuthError) {
        if (error.retryAfterSeconds !== undefined) {
          reply.header("Retry-After", String(error.retryAfterSeconds));
        }
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }

      if (error instanceof DataError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }

      if (error instanceof MetadataError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }

      if (error instanceof ZodError) {
        const message = error.issues
          .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
          .join("; ");
        const body: ErrorResponse = {
          error: {
            code: "INVALID_INPUT",
            message,
          },
        };
        return reply.status(400).send(body);
      }

      const statusCode =
        typeof error.statusCode === "number" && error.statusCode >= 400 ? error.statusCode : 500;
      const code = error.code || (statusCode >= 500 ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST");
      const message = statusCode >= 500 ? "Internal server error" : error.message;

      request.log.error({ err: error, statusCode }, "Request error");

      const body: ErrorResponse = {
        error: {
          code,
          message,
        },
      };
      return reply.status(statusCode).send(body);
    },
  );

  const sessionIdleHours = options.sessionIdleHours;
  const sessionAbsoluteDays = options.sessionAbsoluteDays;
  const sessionService =
    options.sessionService ??
    new SessionService(routableDb, {
      ...(sessionIdleHours !== undefined
        ? { idleTimeoutMs: sessionIdleHours * 60 * 60 * 1000 }
        : {}),
      ...(sessionAbsoluteDays !== undefined
        ? { absoluteTimeoutMs: sessionAbsoluteDays * 24 * 60 * 60 * 1000 }
        : {}),
    });
  const hashLimiter =
    options.passwordHashLimiter ??
    new PasswordHashLimiter({
      maxConcurrent: options.scryptMaxConcurrent ?? DEFAULT_SCRYPT_MAX_CONCURRENT,
      queueTimeoutMs: options.scryptQueueTimeoutMs ?? DEFAULT_SCRYPT_QUEUE_TIMEOUT_MS,
    });
  const throttleService =
    options.throttleService ??
    new LoginThrottleService(routableDb, {
      ...(options.loginMaxFailures !== undefined ? { maxFailures: options.loginMaxFailures } : {}),
      ...(options.loginWindowMinutes !== undefined
        ? { windowMs: options.loginWindowMinutes * 60 * 1000 }
        : {}),
      ...(options.loginLockMinutes !== undefined
        ? { lockMs: options.loginLockMinutes * 60 * 1000 }
        : {}),
      ...(options.loginIpMaxAttempts !== undefined
        ? { ipMaxAttempts: options.loginIpMaxAttempts }
        : {}),
      ...(options.loginIpWindowMinutes !== undefined
        ? { ipWindowMs: options.loginIpWindowMinutes * 60 * 1000 }
        : {}),
    });
  const eventLogger = new AuthEventLogger(routableDb);
  const companyService = new CompanyService(routableDb);
  const userService = new UserService(routableDb, scryptN);
  const loginService = new AuthLoginService(
    routableDb,
    sessionService,
    throttleService,
    eventLogger,
    scryptN,
    hashLimiter,
  );
  const devAuthEnabled =
    options.enableDevAuth ??
    (process.env.ENABLE_DEV_AUTH === "true" && process.env.NODE_ENV !== "production");
  const devProvider = devAuthEnabled
    ? new DevTokenAuthProvider(options.devApiToken ?? "", options.devUsers ?? [])
    : null;
  const apiKeyService = new ApiKeyService(routableDb);
  const webhookService = new WebhookService(routableDb);
  const authProvider =
    options.authProvider ??
    new CompositeAuthProvider(devProvider, new SessionAuthProvider(sessionService, apiKeyService));
  const authPreHandler = createAuthPreHandler(authProvider);
  const csrfPreHandler = createCsrfPreHandler(options.appOrigin ?? process.env.APP_ORIGIN, {
    subdomainRouting,
    isVisibleDb: (dbName) => dbManager.isVisibleDatabase(dbName),
  });
  const authedCsrfPreHandlers = [authPreHandler, csrfPreHandler];
  const adminPreHandlers = [authPreHandler, requireRole("admin"), csrfPreHandler];

  const cookieSecure = options.cookieSecure ?? process.env.NODE_ENV === "production";

  await registerHealthRoutes(app, routableDb);
  await registerDbManagerRoutes(app, dbManager);
  await registerMeRoutes(app, authPreHandler, authedCsrfPreHandlers, {
    db: routableDb,
    sessionService,
    userService,
    throttleService,
    eventLogger,
    cookieSecure,
  });
  await registerAuthRoutes(app, authedCsrfPreHandlers, authPreHandler, {
    loginService,
    sessionService,
    userService,
    throttleService,
    eventLogger,
    companyService,
    db: routableDb,
    cookieSecure,
    poolRegistry,
    dbManager,
  });
  await registerAdminCompanyRoutes(app, adminPreHandlers, companyService, eventLogger);
  await registerAdminUserRoutes(app, adminPreHandlers, userService, eventLogger);
  await registerAdminRolesLogsRoutes(app, routableDb, adminPreHandlers, eventLogger);
  await registerMetaRoutes(app, routableDb, adminPreHandlers, {
    ...(options.lockTimeoutMs !== undefined ? { lockTimeoutMs: options.lockTimeoutMs } : {}),
    ...(options.statementTimeoutMs !== undefined
      ? { statementTimeoutMs: options.statementTimeoutMs }
      : {}),
  });
  await registerPermissionRoutes(app, routableDb, adminPreHandlers);
  await registerRecordRuleRoutes(app, routableDb, adminPreHandlers);
  await registerActionRoutes(app, routableDb, adminPreHandlers);
  await registerRuleRoutes(app, routableDb, adminPreHandlers);
  const secretsService = new AppSecretsService(routableDb, options.appSecretsKey);
  await registerScriptRoutes(app, routableDb, adminPreHandlers, { secretsService });
  const runtimeCache = new ModelRuntimeCache({
    getNamespace: () => poolRegistry.getActiveDbName(),
  });
  await registerSequenceRoutes(app, routableDb, adminPreHandlers);
  await registerWizardRoutes(app, routableDb, adminPreHandlers);
  await registerWorkflowRoutes(app, routableDb, runtimeCache, adminPreHandlers);
  const smtpPortRaw =
    options.smtp?.port ??
    (process.env.SMTP_PORT !== undefined ? Number(process.env.SMTP_PORT) : 587);
  const smtpConfig: SmtpConfig = {
    ...(options.smtp?.host !== undefined
      ? { host: options.smtp.host }
      : process.env.SMTP_HOST !== undefined && process.env.SMTP_HOST.trim().length > 0
        ? { host: process.env.SMTP_HOST.trim() }
        : {}),
    port: Number.isSafeInteger(smtpPortRaw) && smtpPortRaw > 0 ? smtpPortRaw : 587,
    secure: options.smtp?.secure ?? process.env.SMTP_SECURE === "true",
    ...(options.smtp?.user !== undefined
      ? { user: options.smtp.user }
      : process.env.SMTP_USER !== undefined && process.env.SMTP_USER.trim().length > 0
        ? { user: process.env.SMTP_USER.trim() }
        : {}),
    ...(options.smtp?.pass !== undefined
      ? { pass: options.smtp.pass }
      : process.env.SMTP_PASS !== undefined && process.env.SMTP_PASS.length > 0
        ? { pass: process.env.SMTP_PASS }
        : {}),
    from:
      options.smtp?.from ??
      (process.env.SMTP_FROM !== undefined && process.env.SMTP_FROM.trim().length > 0
        ? process.env.SMTP_FROM.trim()
        : "Silver & Moon <noreply@localhost>"),
  };
  const mailer = options.mailer ?? createMailer(smtpConfig);
  const notificationService = new NotificationService(
    routableDb,
    new JobService(routableDb),
    mailer,
    smtpConfig,
  );

  await registerJobRoutes(app, routableDb, adminPreHandlers);
  await registerNotificationRoutes(
    app,
    notificationService,
    authPreHandler,
    authedCsrfPreHandlers,
    adminPreHandlers,
  );
  await registerCatalogRoutes(app, routableDb, authPreHandler);
  const dashboardService = new DashboardService(routableDb);
  await registerDashboardRoutes(app, dashboardService, adminPreHandlers, authedCsrfPreHandlers);
  const customViewService = new CustomViewService(routableDb);
  await registerCustomViewRoutes(app, customViewService, adminPreHandlers, authedCsrfPreHandlers);
  const currencyService = new CurrencyService(routableDb);
  await registerCurrencyRoutes(
    app,
    routableDb,
    currencyService,
    adminPreHandlers,
    authedCsrfPreHandlers,
  );
  const ledgerService = new LedgerService(routableDb, runtimeCache, undefined, routableDataDb);
  await registerLedgerRoutes(app, routableDb, ledgerService, authedCsrfPreHandlers);
  const docConversionService = new DocConversionService(
    routableDb,
    runtimeCache,
    undefined,
    routableDataDb,
  );
  await registerDocConversionRoutes(
    app,
    routableDb,
    docConversionService,
    adminPreHandlers,
    authedCsrfPreHandlers,
  );
  const automationService = new AutomationService(routableDb, runtimeCache, routableDataDb, {
    docConversionService,
    logError: (err) => {
      app.log.error({ err }, "Automation engine error");
    },
  });
  await registerAutomationRoutes(app, routableDb, automationService, adminPreHandlers);
  await registerIntegrationRoutes(
    app,
    routableDb,
    apiKeyService,
    webhookService,
    adminPreHandlers,
    authPreHandler,
  );

  await registerMenuRoutes(app, routableDb, adminPreHandlers);
  await registerModelExtensionRoutes(app, routableDb, adminPreHandlers, runtimeCache);
  await registerAppSettingsRoutes(app, routableDb, authedCsrfPreHandlers, adminPreHandlers);

  await registerDataRoutes(app, routableDb, authedCsrfPreHandlers, {
    runtimeCache,
    ...(routableDataDb ? { dataDb: routableDataDb } : {}),
    secretsService,
    ...(options.httpFetchTransport ? { httpFetchTransport: options.httpFetchTransport } : {}),
    onAutomationTrigger: (ctx) => automationService.dispatchTrigger(ctx),
  });
  await registerChatterRoutes(app, routableDb, authedCsrfPreHandlers, adminPreHandlers, {
    runtimeCache,
    ...(routableDataDb ? { dataDb: routableDataDb } : {}),
    secretsService,
    ...(options.httpFetchTransport ? { httpFetchTransport: options.httpFetchTransport } : {}),
  });
  const attachmentAllowedMimes =
    options.attachmentAllowedMimes ??
    (process.env.ATTACHMENT_ALLOWED_MIMES
      ? process.env.ATTACHMENT_ALLOWED_MIMES.split(",")
          .map((m) => m.trim().toLowerCase())
          .filter((m) => m.length > 0)
      : undefined);
  const attachmentService = new AttachmentService(routableDb, runtimeCache, attachmentStorage, {
    maxBytes: attachmentMaxBytes,
    ...(attachmentAllowedMimes && attachmentAllowedMimes.length > 0
      ? { allowedMimes: attachmentAllowedMimes }
      : {}),
    ...(options.attachmentScanner ? { scanner: options.attachmentScanner } : {}),
    getDbName: () => poolRegistry.getActiveDbName(),
    logError: (err) => {
      app.log.error({ err }, "Unexpected database error in attachment service");
    },
  });
  await registerAttachmentRoutes(app, routableDb, attachmentService, authedCsrfPreHandlers);

  const pdfRenderer = options.pdfRenderer ?? new ChromiumPdfRenderer();
  const printTemplateService = new PrintTemplateService(routableDb, runtimeCache, pdfRenderer);
  await registerPrintTemplateRoutes(
    app,
    routableDb,
    printTemplateService,
    adminPreHandlers,
    authedCsrfPreHandlers,
  );
  const emailTemplateService = new EmailTemplateService(
    routableDb,
    runtimeCache,
    printTemplateService,
  );
  automationService.setEmailTemplateService(emailTemplateService);
  await registerEmailTemplateRoutes(
    app,
    routableDb,
    emailTemplateService,
    adminPreHandlers,
    authedCsrfPreHandlers,
  );
  const portalWorkflowExecutor = new WorkflowExecutor(
    routableDb,
    runtimeCache,
    (err) => {
      app.log.error({ err }, "Portal workflow transition error");
    },
    secretsService,
    options.httpFetchTransport,
    routableDataDb,
    (ctx) => automationService.dispatchTrigger(ctx),
  );
  const portalLinkService = new PortalLinkService(routableDb, runtimeCache, {
    printTemplateService,
    workflowExecutor: portalWorkflowExecutor,
  });
  await registerPortalRoutes(app, routableDb, portalLinkService, authedCsrfPreHandlers);
  await registerPackageRoutes(app, routableDb, adminPreHandlers, runtimeCache);
  await registerCompatRoutes(app, routableDb, adminPreHandlers);
  const galleryPreHandlers = [authPreHandler, requireAnyRole(["admin", "builder"]), csrfPreHandler];
  const envAppsPaths =
    options.appsPaths ??
    (process.env.APPS_PATHS
      ? process.env.APPS_PATHS.split(path.delimiter === ";" ? /[,;]/ : /[,:]/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
      : []);
  const envConfigFile = options.silvermoonConfigFile ?? process.env.SILVERMOON_CONFIG_FILE;
  await registerGalleryRoutes(app, routableDb, galleryPreHandlers, runtimeCache, {
    appsPaths: envAppsPaths,
    ...(envConfigFile ? { configFile: envConfigFile } : {}),
    ...(options.includeBundledStarters !== undefined
      ? { includeBundledStarters: options.includeBundledStarters }
      : {}),
  });
  app.addHook("onClose", async () => {
    await pdfRenderer.close();
    await closeDefaultScriptWorkerPool();
    await dbManager.close();
    await poolRegistry.closeAll();
  });

  const jobWorkerEnabled =
    options.jobWorkerEnabled ??
    (process.env.JOB_WORKER_ENABLED !== undefined
      ? process.env.JOB_WORKER_ENABLED === "true"
      : process.env.NODE_ENV !== "test");

  if (jobWorkerEnabled) {
    const jobWorker = new JobWorker(routableDb, runtimeCache, {
      ...(options.jobPollIntervalMs !== undefined
        ? { pollIntervalMs: options.jobPollIntervalMs }
        : {}),
      ...(options.jobLeaseTimeoutMs !== undefined
        ? { leaseTimeoutMs: options.jobLeaseTimeoutMs }
        : {}),
      ...(options.webhookHttpClient ? { webhookHttpClient: options.webhookHttpClient } : {}),
      secretsService,
      ...(options.httpFetchTransport ? { httpFetchTransport: options.httpFetchTransport } : {}),
      ...(routableDataDb ? { dataDb: routableDataDb } : {}),
      poolRegistry,
      dbManager,
      mailer,
      printService: printTemplateService,
      attachmentService,
      onError: (err) => {
        app.log.error({ err }, "JobWorker tick failed");
      },
    });
    app.addHook("onReady", async () => {
      jobWorker.start();
    });
    app.addHook("onClose", async () => {
      await jobWorker.stop();
    });
  }

  return app;
}
