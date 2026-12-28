export const queryKeys = {
  health: () => ["health"] as const,
  auth: {
    me: () => ["auth", "me"] as const,
  },
  me: {
    notifications: (params?: Record<string, unknown>) =>
      ["me", "notifications", params ?? {}] as const,
    notificationsAll: () => ["me", "notifications"] as const,
    notificationsUnreadCount: () => ["me", "notifications", "unread-count"] as const,
    sessions: () => ["me", "sessions"] as const,
  },
  catalog: {
    byCompany: (companyCode: string) => ["catalog", companyCode] as const,
  },
  data: {
    list: (companyCode: string, app: string, model: string, params?: Record<string, unknown>) =>
      ["data", companyCode, app, model, "list", params ?? {}] as const,
    detail: (companyCode: string, app: string, model: string, id: string) =>
      ["data", companyCode, app, model, "detail", id] as const,
    history: (
      companyCode: string,
      app: string,
      model: string,
      id: string,
      params?: Record<string, unknown>,
    ) => ["data", companyCode, app, model, "history", id, params ?? {}] as const,
    attachments: (companyCode: string, app: string, model: string, id: string) =>
      ["data", companyCode, app, model, "attachments", id] as const,
    chatter: (companyCode: string, app: string, model: string, id: string) =>
      ["data", companyCode, app, model, "chatter", id] as const,
    activities: (companyCode: string, app: string, model: string, id: string) =>
      ["data", companyCode, app, model, "activities", id] as const,
    mentionableUsers: (companyCode: string) => ["data", companyCode, "mentionable-users"] as const,
    dashboards: (appId?: string) =>
      appId ? (["data", "dashboards", appId] as const) : (["data", "dashboards"] as const),
    aggregate: (
      companyCode: string,
      app: string,
      model: string,
      params?: Record<string, unknown>,
    ) => ["data", companyCode, app, model, "aggregate", params ?? {}] as const,
  },
  meta: {
    overview: () => ["meta", "overview"] as const,
    model: (modelId: string) => ["meta", "model", modelId] as const,
    verify: (modelId: string) => ["meta", "verify", modelId] as const,
    changes: (modelId: string) => ["meta", "changes", modelId] as const,
    permissions: () => ["meta", "permissions"] as const,
    scripts: (params?: Record<string, unknown>) => ["meta", "scripts", params ?? {}] as const,
    scriptsAll: () => ["meta", "scripts"] as const,
    script: (scriptId: string) => ["meta", "script", scriptId] as const,
    scriptVersions: (scriptId: string) => ["meta", "script-versions", scriptId] as const,
    scriptLogs: (scriptId: string, params?: Record<string, unknown>) =>
      ["meta", "script-logs", scriptId, params ?? {}] as const,
    scriptTypes: (params?: Record<string, unknown>) =>
      ["meta", "script-types", params ?? {}] as const,
    rules: (params?: Record<string, unknown>) => ["meta", "rules", params ?? {}] as const,
    rulesAll: () => ["meta", "rules"] as const,
    rule: (ruleId: string) => ["meta", "rule", ruleId] as const,
    actions: (params?: Record<string, unknown>) => ["meta", "actions", params ?? {}] as const,
    actionsAll: () => ["meta", "actions"] as const,
    action: (actionId: string) => ["meta", "action", actionId] as const,
    wizards: (params?: Record<string, unknown>) => ["meta", "wizards", params ?? {}] as const,
    wizardsAll: () => ["meta", "wizards"] as const,
    wizard: (wizardId: string) => ["meta", "wizard", wizardId] as const,
    sequences: (params?: Record<string, unknown>) => ["meta", "sequences", params ?? {}] as const,
    sequencesAll: () => ["meta", "sequences"] as const,
    sequence: (sequenceId: string) => ["meta", "sequence", sequenceId] as const,
    workflow: (modelId: string) => ["meta", "workflow", modelId] as const,
    workflows: (modelId: string) => ["meta", "workflows", modelId] as const,
    activityTypes: (modelId: string) => ["meta", "activity-types", modelId] as const,
    printTemplates: (modelId: string) => ["meta", "print-templates", modelId] as const,
    schedules: (params?: Record<string, unknown>) => ["meta", "schedules", params ?? {}] as const,
    schedulesAll: () => ["meta", "schedules"] as const,
    indexes: (modelId: string) => ["meta", "indexes", modelId] as const,
    docConversions: (modelId: string) => ["meta", "doc-conversions", modelId] as const,
    automations: (modelId: string) => ["meta", "automations", modelId] as const,
    automationRuns: (automationId: string) => ["meta", "automation-runs", automationId] as const,
    dashboards: (appId?: string) =>
      appId ? (["meta", "dashboards", appId] as const) : (["meta", "dashboards"] as const),
    dashboard: (dashboardId: string) => ["meta", "dashboard", dashboardId] as const,
    openApiSpec: () => ["meta", "openapi-spec"] as const,
    packagesHistory: (appId?: string) => ["meta", "packages", "history", appId ?? "all"] as const,
    packagesLicenses: () => ["meta", "packages", "licenses"] as const,
    starterApps: () => ["meta", "packages", "starter-apps"] as const,
    compatibility: (appId: string) => ["meta", "compatibility", appId] as const,
    appExtensions: (appId: string) => ["meta", "app-extensions", appId] as const,
  },
  admin: {
    users: (params?: Record<string, unknown>) => ["admin", "users", params ?? {}] as const,
    usersAll: () => ["admin", "users"] as const,
    user: (userId: string) => ["admin", "user", userId] as const,
    companies: () => ["admin", "companies"] as const,
    companyMembers: (companyId: string, params?: Record<string, unknown>) =>
      ["admin", "company-members", companyId, params ?? {}] as const,
    roles: () => ["admin", "roles"] as const,
    roleCapabilities: () => ["admin", "role-capabilities"] as const,
    changeLog: (params?: Record<string, unknown>) => ["admin", "change-log", params ?? {}] as const,
    changeLogAll: () => ["admin", "change-log"] as const,
    authEvents: (params?: Record<string, unknown>) =>
      ["admin", "auth-events", params ?? {}] as const,
    authEventsAll: () => ["admin", "auth-events"] as const,
    jobs: (params?: Record<string, unknown>) => ["admin", "jobs", params ?? {}] as const,
    jobsAll: () => ["admin", "jobs"] as const,
    job: (jobId: string) => ["admin", "job", jobId] as const,
    notificationsStatus: () => ["admin", "notifications", "status"] as const,
    apiKeys: () => ["admin", "api-keys"] as const,
    webhooks: () => ["admin", "webhooks"] as const,
    currencies: () => ["admin", "currencies"] as const,
    exchangeRates: (companyId: string, currencyCode?: string) =>
      ["admin", "exchange-rates", companyId, currencyCode ?? "all"] as const,
  },
  currencies: {
    runtime: (companyId: string) => ["currencies", "runtime", companyId] as const,
  },
};
