import { type AppIconConfig, PRESET_APP_ICONS, type PresetAppIcon } from "@erp/shared";

export interface RingPosition {
  x: number;
  y: number;
  ring: number;
}

export interface CircularRingLayout {
  positions: RingPosition[];
  containerRadius: number;
}

export interface CircularRingOptions {
  itemSize?: number;
  ringGap?: number;
  padding?: number;
}

/**
 * Places `count` items in expanding concentric rings:
 * ring 0 = 1 center item, ring 1 = up to 6 items, ring 2 = up to 12 items, ring k = 6*k items.
 */
export function computeCircularRingPositions(
  count: number,
  options: CircularRingOptions = {},
): CircularRingLayout {
  const itemSize = options.itemSize ?? 88;
  const ringGap = options.ringGap ?? 28;
  const padding = options.padding ?? 24;

  if (count <= 0) {
    return { positions: [], containerRadius: itemSize / 2 + padding };
  }

  const positions: RingPosition[] = [];
  let remaining = count;
  let ring = 0;

  while (remaining > 0) {
    if (ring === 0) {
      positions.push({ x: 0, y: 0, ring: 0 });
      remaining -= 1;
      ring += 1;
      continue;
    }

    const capacity = 6 * ring;
    const itemsInRing = Math.min(remaining, capacity);
    const radius = ring * (itemSize + ringGap);

    for (let i = 0; i < itemsInRing; i += 1) {
      // Start at -90deg (top) and distribute evenly clockwise
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / itemsInRing;
      positions.push({
        x: Math.round(Math.cos(angle) * radius * 100) / 100,
        y: Math.round(Math.sin(angle) * radius * 100) / 100,
        ring,
      });
    }

    remaining -= itemsInRing;
    ring += 1;
  }

  const maxRing = positions[positions.length - 1]?.ring ?? 0;
  const outerRadius = maxRing === 0 ? 0 : maxRing * (itemSize + ringGap);
  const containerRadius = outerRadius + itemSize / 2 + padding;

  return { positions, containerRadius };
}

export interface ProximityScaleOptions {
  maxDistance?: number;
  maxScale?: number;
  minScale?: number;
  isActive?: boolean;
  reducedMotion?: boolean;
}

/**
 * Computes Apple Watch-style proximity/hover scale factor.
 * Always returns `1.0` when `reducedMotion === true`.
 */
export function computeProximityScale(
  distance: number,
  options: ProximityScaleOptions = {},
): number {
  if (options.reducedMotion) {
    return 1.0;
  }

  const maxScale = options.maxScale ?? 1.22;
  const minScale = options.minScale ?? 0.96;
  const maxDistance = options.maxDistance ?? 180;

  if (options.isActive) {
    return maxScale;
  }

  if (!Number.isFinite(distance) || distance >= maxDistance) {
    return minScale;
  }

  const clamped = Math.max(0, distance);
  const t = 1 - clamped / maxDistance;
  const smooth = t * t * (3 - 2 * t);
  return Math.round((minScale + (maxScale - minScale) * smooth) * 1000) / 1000;
}

const OFFICIAL_APP_ICONS: Record<string, AppIconConfig> = {
  contacts: {
    kind: "preset",
    icon: "Users",
    color: "#ffffff",
    bgColor: "#2563eb",
  },
  sales: {
    kind: "preset",
    icon: "ShoppingBag",
    color: "#ffffff",
    bgColor: "#059669",
  },
  inventory: {
    kind: "preset",
    icon: "Warehouse",
    color: "#ffffff",
    bgColor: "#d97706",
  },
  accounting: {
    kind: "preset",
    icon: "Calculator",
    color: "#ffffff",
    bgColor: "#7c3aed",
  },
  service_desk: {
    kind: "preset",
    icon: "Headphones",
    color: "#ffffff",
    bgColor: "#0891b2",
  },
};

const FALLBACK_BG_COLORS = [
  "#0f172a",
  "#1d4ed8",
  "#047857",
  "#7c3aed",
  "#b45309",
  "#be123c",
  "#0e7490",
  "#4338ca",
] as const;

function hashApiName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function resolveAppIconConfig(
  appApiName: string,
  iconConfig?: AppIconConfig | null,
): AppIconConfig {
  if (iconConfig) {
    return iconConfig;
  }

  const official = OFFICIAL_APP_ICONS[appApiName];
  if (official) {
    return official;
  }

  const h = hashApiName(appApiName);
  const bgColor = FALLBACK_BG_COLORS[h % FALLBACK_BG_COLORS.length] ?? "#0f172a";
  const icon: PresetAppIcon = PRESET_APP_ICONS[h % PRESET_APP_ICONS.length] ?? "AppWindow";
  return {
    kind: "preset",
    icon,
    color: "#ffffff",
    bgColor,
  };
}

export const APP_PRIMARY_MODEL_MAP: Readonly<Record<string, string>> = {
  crm: "crm_lead",
  accounting: "invoice",
  inventory: "stock_picking",
  manufacturing: "mrp_production",
  purchase: "purchase_order",
  sales: "sales_order",
  products: "product",
  contacts: "partner",
  pos: "pos_session",
};

export interface AppLandingTarget {
  apiName: string;
  defaultDashboardId?: string | null;
  models: readonly { apiName: string }[];
}

/**
 * Computes the canonical landing route when opening an app from the Lunar OS
 * desktop, dock, launchpad, circular launcher, or `/c/:companyCode/apps/:app`.
 * Routes to the app's main dashboard when configured, otherwise picks the
 * app's primary operational model when present, falling back to the first
 * accessible model or the company home screen.
 */
export function resolveAppLandingPath(companyCode: string, app: AppLandingTarget): string {
  const safeCompany = encodeURIComponent(companyCode);
  const safeApp = encodeURIComponent(app.apiName);
  if (app.defaultDashboardId) {
    return `/c/${safeCompany}/apps/${safeApp}/dashboard`;
  }
  const preferredModelApiName = APP_PRIMARY_MODEL_MAP[app.apiName];
  if (preferredModelApiName) {
    const preferredModel = app.models.find((m) => m.apiName === preferredModelApiName);
    if (preferredModel) {
      return `/c/${safeCompany}/apps/${safeApp}/${encodeURIComponent(preferredModel.apiName)}`;
    }
  }
  const firstModel = app.models[0];
  if (firstModel) {
    return `/c/${safeCompany}/apps/${safeApp}/${encodeURIComponent(firstModel.apiName)}`;
  }
  return `/c/${safeCompany}`;
}

export function getAppLandingPath(companyCode: string, app: AppLandingTarget): string {
  return resolveAppLandingPath(companyCode, app);
}
