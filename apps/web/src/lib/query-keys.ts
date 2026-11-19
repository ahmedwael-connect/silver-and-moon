export const queryKeys = {
  health: () => ["health"] as const,
  auth: {
    me: () => ["auth", "me"] as const,
  },
  catalog: {
    byCompany: (companyCode: string) => ["catalog", companyCode] as const,
  },
  data: {
    list: (companyCode: string, app: string, model: string, params?: Record<string, unknown>) =>
      ["data", companyCode, app, model, "list", params ?? {}] as const,
    detail: (companyCode: string, app: string, model: string, id: string) =>
      ["data", companyCode, app, model, "detail", id] as const,
  },
};
