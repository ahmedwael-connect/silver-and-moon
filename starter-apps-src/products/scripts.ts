import { script } from "@silvermoon/sdk";

export const scripts = [
  script({
    name: "uom_lib",
    label: "UoM Conversion Library",
    trigger: "library",
    modelApiName: null,
    watchFields: null,
    sourceTs: `export interface UomSpec {
  id?: string;
  name?: string;
  category_id: string;
  uom_type?: "reference" | "bigger" | "smaller" | string;
  ratio: string | number;
  rounding?: string | number;
}

function parseScaledDecimal(value: string | number, label: string): { scaled: bigint; scale: number } {
  const raw = String(value).trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) {
    throw new Error("Invalid decimal value for " + label + ": " + raw);
  }
  const negative = raw.startsWith("-");
  const abs = negative ? raw.slice(1) : raw;
  const parts = abs.split(".");
  const intPart = parts[0] ?? "0";
  const fracPart = parts[1] ?? "";
  const combined = BigInt(intPart + fracPart);
  return {
    scaled: negative ? -combined : combined,
    scale: fracPart.length,
  };
}

function formatScaledDecimal(scaled: bigint, scale: number): string {
  if (scale <= 0) {
    return scaled.toString();
  }
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const digits = abs.toString().padStart(scale + 1, "0");
  const intPart = digits.slice(0, digits.length - scale);
  const fracPart = digits.slice(digits.length - scale).replace(/0+$/, "");
  const sign = negative ? "-" : "";
  return fracPart.length > 0 ? sign + intPart + "." + fracPart : sign + intPart;
}

function roundToIncrement(num: bigint, den: bigint, stepNum: bigint, stepDen: bigint): { num: bigint; den: bigint } {
  if (stepNum <= 0n || stepDen <= 0n) {
    return { num, den };
  }
  // Divide (num/den) by (stepNum/stepDen) => (num * stepDen) / (den * stepNum)
  const scaledNum = num * stepDen;
  const scaledDen = den * stepNum;
  const negative = scaledNum < 0n;
  const absNum = negative ? -scaledNum : scaledNum;
  const half = scaledDen / 2n;
  const q = (absNum + half) / scaledDen;
  const roundedUnits = negative ? -q : q;
  return { num: roundedUnits * stepNum, den: stepDen };
}

function pow10(n: number): bigint {
  let result = 1n;
  for (let i = 0; i < n; i += 1) {
    result *= 10n;
  }
  return result;
}

function toFactorToReference(uom: UomSpec): { num: bigint; den: bigint } {
  const ratio = parseScaledDecimal(uom.ratio, "ratio");
  if (ratio.scaled <= 0n) {
    throw new Error("UoM ratio must be greater than zero for " + String(uom.name ?? uom.id ?? "UoM"));
  }
  const ratioDen = pow10(ratio.scale);
  if (uom.uom_type === "reference") {
    return { num: 1n, den: 1n };
  }
  // In both bigger (e.g. Dozen ratio=12) and smaller (e.g. g ratio=0.001),
  // ratio represents how many reference units equal 1 unit of this UoM.
  return { num: ratio.scaled, den: ratioDen };
}

export function convertUom(qty: string | number, fromUom: UomSpec, toUom: UomSpec): number {
  if (!fromUom || !toUom) {
    throw new Error("Both source and target units of measure are required");
  }
  if (!fromUom.category_id || !toUom.category_id || fromUom.category_id !== toUom.category_id) {
    const fromLabel = String(fromUom.name ?? fromUom.id ?? "unknown");
    const toLabel = String(toUom.name ?? toUom.id ?? "unknown");
    throw new Error(
      "Cannot convert between different UoM categories (" +
        fromLabel +
        " [" +
        String(fromUom.category_id ?? "") +
        "] -> " +
        toLabel +
        " [" +
        String(toUom.category_id ?? "") +
        "])",
    );
  }
  const parsedQty = parseScaledDecimal(qty, "qty");
  const fromFactor = toFactorToReference(fromUom);
  const toFactor = toFactorToReference(toUom);

  // targetQty = qty * fromFactor / toFactor
  const num = parsedQty.scaled * fromFactor.num * toFactor.den;
  const den = pow10(parsedQty.scale) * fromFactor.den * toFactor.num;

  const roundingVal = toUom.rounding !== undefined && toUom.rounding !== null ? toUom.rounding : "0.0100";
  const parsedRounding = parseScaledDecimal(roundingVal, "rounding");
  const rounded = roundToIncrement(num, den, parsedRounding.scaled, pow10(parsedRounding.scale));

  const targetScale = Math.max(parsedRounding.scale, 4);
  const scaledOut = (rounded.num * pow10(targetScale)) / rounded.den;
  return Number(formatScaledDecimal(scaledOut, targetScale));
}
`,
    enabled: true,
  }),
  script({
    name: "product_auto_default_variant",
    label: "Auto-Create Default Variant",
    trigger: "after_create",
    modelApiName: "product",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const productId = String(rec.id ?? "");
const sku = String(rec.default_code ?? "").trim();
if (!productId || !sku) {
  return {};
}
const existing = db.query("products", "product_variant", {
  filter: {
    and: [
      { field: "product_id", op: "eq", value: productId },
      { field: "is_default", op: "eq", value: true },
    ],
  },
  limit: 1,
});
if (existing.data.length > 0) {
  return { variantId: existing.data[0]?.id, skipped: true };
}
const listPrice = String(rec.list_price ?? "0.00");
const standardCost = String(rec.standard_cost ?? "0.00");
const payload: Record<string, unknown> = {
  product_id: productId,
  sku,
  variant_name: String(rec.name ?? sku),
  price_extra: "0.00",
  effective_price: listPrice,
  standard_cost: standardCost,
  is_default: true,
  active: true,
};
if (rec.barcode && String(rec.barcode).trim() !== "") {
  payload.barcode = String(rec.barcode).trim();
}
const created = db.create("products", "product_variant", payload);
return { variantId: created.id };
`,
    enabled: true,
  }),
  script({
    name: "variant_before_create",
    label: "Product Variant Before Create",
    trigger: "before_create",
    modelApiName: "product_variant",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const extra = new Decimal(String(rec.price_extra ?? "0.00"));
let base = new Decimal("0.00");
if (rec.product_id) {
  const parent = db.get("products", "product", String(rec.product_id));
  if (parent && parent.list_price !== null && parent.list_price !== undefined) {
    base = new Decimal(String(parent.list_price));
  }
}
return {
  effective_price: base.add(extra).round(2, "HALF_UP").toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "variant_before_update",
    label: "Product Variant Before Update",
    trigger: "before_update",
    modelApiName: "product_variant",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const prev = ctx.previous ?? {};
const extra = new Decimal(String(rec.price_extra ?? prev.price_extra ?? "0.00"));
const productId = rec.product_id !== undefined ? rec.product_id : prev.product_id;
let base = new Decimal("0.00");
if (productId) {
  const parent = db.get("products", "product", String(productId));
  if (parent && parent.list_price !== null && parent.list_price !== undefined) {
    base = new Decimal(String(parent.list_price));
  }
}
return {
  effective_price: base.add(extra).round(2, "HALF_UP").toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "generate_variants",
    label: "Generate Variants",
    trigger: "action",
    modelApiName: "product",
    watchFields: null,
    sourceTs: `function toCents(value: unknown): bigint {
  const raw = String(value ?? "0").trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) {
    return 0n;
  }
  const negative = raw.startsWith("-");
  const abs = negative ? raw.slice(1) : raw;
  const parts = abs.split(".");
  const intPart = parts[0] ?? "0";
  const fracPart = (parts[1] ?? "").padEnd(2, "0").slice(0, 2);
  const cents = BigInt(intPart + fracPart);
  return negative ? -cents : cents;
}

function fromCents(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const digits = abs.toString().padStart(3, "0");
  return (negative ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2);
}

const rec = ctx.record;
const productId = String(rec.id ?? "");
const baseSku = String(rec.default_code ?? "").trim();
const baseName = String(rec.name ?? baseSku).trim();
const basePriceCents = toCents(rec.list_price);
const baseCost = String(rec.standard_cost ?? "0.00");

if (!productId || !baseSku) {
  abort("VALIDATION_ERROR", "Product must have an internal reference (SKU) before generating variants.");
}

interface VariantCombo {
  sku?: string;
  barcode?: string;
  variant_name?: string;
  attribute_value_ids?: string[];
  price_extra?: string | number;
}

const actionPayload = (ctx as unknown as { payload?: Record<string, unknown> }).payload ?? {};
const rawCombos = Array.isArray(actionPayload.combinations)
  ? (actionPayload.combinations as VariantCombo[])
  : [];

const existingResult = db.query("products", "product_variant", {
  filter: { field: "product_id", op: "eq", value: productId },
  limit: 200,
});
const existingSkus = new Set<string>();
for (const row of existingResult.data) {
  if (typeof row.sku === "string") {
    existingSkus.add(row.sku);
  }
}

let createdCount = 0;
let skippedCount = 0;

if (rawCombos.length === 0) {
  // Fallback: ensure the default variant exists
  if (existingSkus.has(baseSku)) {
    skippedCount += 1;
  } else {
    db.create("products", "product_variant", {
      product_id: productId,
      sku: baseSku,
      variant_name: baseName,
      price_extra: "0.00",
      effective_price: fromCents(basePriceCents),
      standard_cost: baseCost,
      is_default: true,
      active: true,
    });
    existingSkus.add(baseSku);
    createdCount += 1;
  }
} else {
  for (let i = 0; i < rawCombos.length; i += 1) {
    const combo = rawCombos[i] ?? {};
    const attrIds = Array.isArray(combo.attribute_value_ids)
      ? combo.attribute_value_ids.map((id) => String(id)).filter((id) => id.length > 0)
      : [];

    let extraCents = toCents(combo.price_extra ?? "0.00");
    const attrLabels: string[] = [];

    if (attrIds.length > 0 && combo.price_extra === undefined) {
      extraCents = 0n;
    }

    for (const valId of attrIds) {
      const attrVal = db.get("products", "product_attribute_value", valId);
      if (attrVal) {
        if (typeof attrVal.name === "string" && attrVal.name.length > 0) {
          attrLabels.push(attrVal.name);
        }
        if (combo.price_extra === undefined) {
          extraCents += toCents(attrVal.default_price_extra);
        }
      }
    }

    const suffix =
      attrLabels.length > 0
        ? attrLabels
            .map((l) => l.toUpperCase().replace(/[^A-Z0-9]+/g, ""))
            .filter((s) => s.length > 0)
            .join("-")
        : String(i + 1);
    const sku = typeof combo.sku === "string" && combo.sku.trim().length > 0
      ? combo.sku.trim()
      : baseSku + "-" + suffix;

    if (existingSkus.has(sku)) {
      skippedCount += 1;
      continue;
    }

    const variantName =
      typeof combo.variant_name === "string" && combo.variant_name.trim().length > 0
        ? combo.variant_name.trim()
        : attrLabels.length > 0
          ? baseName + " (" + attrLabels.join(", ") + ")"
          : baseName + " - " + suffix;

    const payload: Record<string, unknown> = {
      product_id: productId,
      sku,
      variant_name: variantName,
      price_extra: fromCents(extraCents),
      effective_price: fromCents(basePriceCents + extraCents),
      standard_cost: baseCost,
      is_default: false,
      active: true,
    };
    if (typeof combo.barcode === "string" && combo.barcode.trim().length > 0) {
      payload.barcode = combo.barcode.trim();
    }
    if (attrIds.length > 0) {
      payload.attribute_value_ids = attrIds;
    }

    db.create("products", "product_variant", payload);
    existingSkus.add(sku);
    createdCount += 1;
  }
}

ui.toast(
  "Variants generated: " + String(createdCount) + " created, " + String(skippedCount) + " skipped.",
  "success",
);
ui.refresh();
return { createdCount, skippedCount };
`,
    enabled: true,
  }),
  script({
    name: "seed_product_defaults",
    label: "Seed Product Defaults",
    trigger: "action",
    modelApiName: "product",
    watchFields: null,
    sourceTs: `const uomCategories = ["Units", "Weight", "Volume", "Length", "Working Time"];
const categoryIdByName: Record<string, string> = {};

let seededCategories = 0;
let seededUoms = 0;
let seededProductCategories = 0;

for (const name of uomCategories) {
  const existing = db.query("products", "uom_category", {
    filter: { field: "name", op: "eq", value: name },
    limit: 1,
  });
  const first = existing.data[0];
  if (first && typeof first.id === "string") {
    categoryIdByName[name] = first.id;
  } else {
    const created = db.create("products", "uom_category", { name });
    categoryIdByName[name] = String(created.id);
    seededCategories += 1;
  }
}

const uomSeeds: Array<{
  category: string;
  name: string;
  uom_type: "reference" | "bigger" | "smaller";
  ratio: string;
  rounding: string;
}> = [
  { category: "Units", name: "Units", uom_type: "reference", ratio: "1.000000", rounding: "1.0000" },
  { category: "Units", name: "Dozen", uom_type: "bigger", ratio: "12.000000", rounding: "1.0000" },
  { category: "Weight", name: "kg", uom_type: "reference", ratio: "1.000000", rounding: "0.0100" },
  { category: "Weight", name: "g", uom_type: "smaller", ratio: "0.001000", rounding: "0.0100" },
  { category: "Volume", name: "L", uom_type: "reference", ratio: "1.000000", rounding: "0.0100" },
  { category: "Volume", name: "mL", uom_type: "smaller", ratio: "0.001000", rounding: "0.0100" },
  { category: "Length", name: "m", uom_type: "reference", ratio: "1.000000", rounding: "0.0100" },
  { category: "Length", name: "cm", uom_type: "smaller", ratio: "0.010000", rounding: "0.0100" },
  { category: "Working Time", name: "Hours", uom_type: "reference", ratio: "1.000000", rounding: "0.0100" },
  { category: "Working Time", name: "Days", uom_type: "bigger", ratio: "8.000000", rounding: "0.0100" },
];

for (const uom of uomSeeds) {
  const catId = categoryIdByName[uom.category];
  if (!catId) continue;
  const existing = db.query("products", "uom", {
    filter: {
      and: [
        { field: "name", op: "eq", value: uom.name },
        { field: "category_id", op: "eq", value: catId },
      ],
    },
    limit: 1,
  });
  if (existing.data.length === 0) {
    db.create("products", "uom", {
      name: uom.name,
      category_id: catId,
      uom_type: uom.uom_type,
      ratio: uom.ratio,
      rounding: uom.rounding,
      active: true,
    });
    seededUoms += 1;
  }
}

const prodCatSeeds: Array<{
  name: string;
  complete_name: string;
  parent_complete_name: string | null;
  costing_method: "standard" | "avco" | "fifo";
  valuation_mode: "manual" | "automated";
}> = [
  {
    name: "All",
    complete_name: "All",
    parent_complete_name: null,
    costing_method: "avco",
    valuation_mode: "manual",
  },
  {
    name: "Goods",
    complete_name: "All / Goods",
    parent_complete_name: "All",
    costing_method: "avco",
    valuation_mode: "manual",
  },
  {
    name: "Raw Materials",
    complete_name: "All / Raw Materials",
    parent_complete_name: "All",
    costing_method: "fifo",
    valuation_mode: "manual",
  },
  {
    name: "Finished Goods",
    complete_name: "All / Finished Goods",
    parent_complete_name: "All",
    costing_method: "avco",
    valuation_mode: "manual",
  },
  {
    name: "Services",
    complete_name: "All / Services",
    parent_complete_name: "All",
    costing_method: "standard",
    valuation_mode: "manual",
  },
];

const prodCatIdByCompleteName: Record<string, string> = {};

for (const cat of prodCatSeeds) {
  const existing = db.query("products", "product_category", {
    filter: { field: "complete_name", op: "eq", value: cat.complete_name },
    limit: 1,
  });
  const first = existing.data[0];
  if (first && typeof first.id === "string") {
    prodCatIdByCompleteName[cat.complete_name] = first.id;
  } else {
    const payload: Record<string, unknown> = {
      name: cat.name,
      complete_name: cat.complete_name,
      costing_method: cat.costing_method,
      valuation_mode: cat.valuation_mode,
    };
    if (cat.parent_complete_name && prodCatIdByCompleteName[cat.parent_complete_name]) {
      payload.parent_id = prodCatIdByCompleteName[cat.parent_complete_name];
    }
    const created = db.create("products", "product_category", payload);
    prodCatIdByCompleteName[cat.complete_name] = String(created.id);
    seededProductCategories += 1;
  }
}

ui.toast(
  "Defaults seeded: " +
    String(seededCategories) +
    " UoM categories, " +
    String(seededUoms) +
    " UoMs, " +
    String(seededProductCategories) +
    " product categories.",
  "success",
);
ui.refresh();
return { seededCategories, seededUoms, seededProductCategories };
`,
    enabled: true,
  }),
];
