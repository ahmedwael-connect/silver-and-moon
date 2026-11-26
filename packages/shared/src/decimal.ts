export type RoundingMode = "HALF_UP" | "HALF_EVEN" | "DOWN" | "UP";

export type DecimalInput = string | number | bigint | Decimal;

const DECIMAL_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

function pow10(exp: number): bigint {
  return 10n ** BigInt(exp);
}

function parseDecimalParts(raw: DecimalInput): { coeff: bigint; scale: number } {
  if (raw instanceof Decimal) {
    return { coeff: raw.coeff, scale: raw.scale };
  }
  if (typeof raw === "bigint") {
    return { coeff: raw, scale: 0 };
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new Error(`Invalid Decimal number: ${String(raw)}`);
    }
    return parseDecimalParts(String(raw));
  }
  if (typeof raw !== "string") {
    throw new Error(`Invalid Decimal input type: ${typeof raw}`);
  }

  const trimmed = raw.trim();
  if (!DECIMAL_RE.test(trimmed)) {
    throw new Error(`Invalid Decimal string: "${raw}"`);
  }

  let sign = 1n;
  let body = trimmed;
  if (body.startsWith("-")) {
    sign = -1n;
    body = body.slice(1);
  } else if (body.startsWith("+")) {
    body = body.slice(1);
  }

  const dotIdx = body.indexOf(".");
  if (dotIdx === -1) {
    const coeff = BigInt(body) * sign;
    return { coeff: coeff === 0n ? 0n : coeff, scale: 0 };
  }

  const intPart = body.slice(0, dotIdx) || "0";
  const fracPart = body.slice(dotIdx + 1);
  const scale = fracPart.length;
  const coeff = BigInt(intPart + fracPart) * sign;
  return { coeff: coeff === 0n ? 0n : coeff, scale };
}

function normalize(coeff: bigint, scale: number): { coeff: bigint; scale: number } {
  if (coeff === 0n) {
    return { coeff: 0n, scale: 0 };
  }
  let c = coeff;
  let s = scale;
  while (s > 0 && c % 10n === 0n) {
    c /= 10n;
    s -= 1;
  }
  return { coeff: c, scale: s };
}

function divideAndRound(
  numerator: bigint,
  denominator: bigint,
  roundingMode: RoundingMode,
): bigint {
  if (denominator === 0n) {
    throw new Error("Division by zero");
  }
  const sign = numerator < 0n !== denominator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;

  const q = absNum / absDen;
  const r = absNum % absDen;
  if (r === 0n) {
    return q * sign;
  }

  let increment = false;
  if (roundingMode === "UP") {
    increment = true;
  } else if (roundingMode === "DOWN") {
    increment = false;
  } else {
    const twiceR = r * 2n;
    if (twiceR > absDen) {
      increment = true;
    } else if (twiceR === absDen) {
      if (roundingMode === "HALF_UP") {
        increment = true;
      } else {
        // HALF_EVEN: round toward even quotient
        increment = q % 2n === 1n;
      }
    }
  }

  const result = increment ? q + 1n : q;
  return result === 0n ? 0n : result * sign;
}

/**
 * Arbitrary-precision base-10 decimal backed by native BigInt.
 * Never uses IEEE-754 floating-point arithmetic.
 */
export class Decimal {
  readonly coeff: bigint;
  readonly scale: number;

  constructor(value: DecimalInput) {
    const parsed = parseDecimalParts(value);
    const norm = normalize(parsed.coeff, parsed.scale);
    this.coeff = norm.coeff;
    this.scale = norm.scale;
  }

  private static fromParts(coeff: bigint, scale: number): Decimal {
    const norm = normalize(coeff, scale);
    const d = Object.create(Decimal.prototype) as Decimal;
    (d as { coeff: bigint }).coeff = norm.coeff;
    (d as { scale: number }).scale = norm.scale;
    return d;
  }

  private align(other: Decimal): { a: bigint; b: bigint; scale: number } {
    const maxScale = Math.max(this.scale, other.scale);
    const a = this.coeff * pow10(maxScale - this.scale);
    const b = other.coeff * pow10(maxScale - other.scale);
    return { a, b, scale: maxScale };
  }

  add(other: DecimalInput): Decimal {
    const o = other instanceof Decimal ? other : new Decimal(other);
    const { a, b, scale } = this.align(o);
    return Decimal.fromParts(a + b, scale);
  }

  sub(other: DecimalInput): Decimal {
    const o = other instanceof Decimal ? other : new Decimal(other);
    const { a, b, scale } = this.align(o);
    return Decimal.fromParts(a - b, scale);
  }

  mul(other: DecimalInput): Decimal {
    const o = other instanceof Decimal ? other : new Decimal(other);
    return Decimal.fromParts(this.coeff * o.coeff, this.scale + o.scale);
  }

  div(other: DecimalInput, scale = 10, roundingMode: RoundingMode = "HALF_UP"): Decimal {
    if (!Number.isInteger(scale) || scale < 0 || scale > 38) {
      throw new Error(`Invalid division scale: ${scale}`);
    }
    const o = other instanceof Decimal ? other : new Decimal(other);
    if (o.coeff === 0n) {
      throw new Error("Division by zero");
    }
    const { a, b } = this.align(o);
    const scaledNumerator = a * pow10(scale);
    const quotient = divideAndRound(scaledNumerator, b, roundingMode);
    return Decimal.fromParts(quotient, scale);
  }

  round(scale = 0, roundingMode: RoundingMode = "HALF_UP"): Decimal {
    if (!Number.isInteger(scale) || scale < 0 || scale > 38) {
      throw new Error(`Invalid round scale: ${scale}`);
    }
    if (this.scale <= scale) {
      return this;
    }
    const factor = pow10(this.scale - scale);
    const rounded = divideAndRound(this.coeff, factor, roundingMode);
    return Decimal.fromParts(rounded, scale);
  }

  abs(): Decimal {
    return this.coeff < 0n ? Decimal.fromParts(-this.coeff, this.scale) : this;
  }

  neg(): Decimal {
    return this.coeff === 0n ? this : Decimal.fromParts(-this.coeff, this.scale);
  }

  cmp(other: DecimalInput): -1 | 0 | 1 {
    const o = other instanceof Decimal ? other : new Decimal(other);
    const { a, b } = this.align(o);
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  eq(other: DecimalInput): boolean {
    return this.cmp(other) === 0;
  }

  gt(other: DecimalInput): boolean {
    return this.cmp(other) > 0;
  }

  gte(other: DecimalInput): boolean {
    return this.cmp(other) >= 0;
  }

  lt(other: DecimalInput): boolean {
    return this.cmp(other) < 0;
  }

  lte(other: DecimalInput): boolean {
    return this.cmp(other) <= 0;
  }

  isZero(): boolean {
    return this.coeff === 0n;
  }

  isNegative(): boolean {
    return this.coeff < 0n;
  }

  isPositive(): boolean {
    return this.coeff > 0n;
  }

  toFixed(scale = 2, roundingMode: RoundingMode = "HALF_UP"): string {
    const rounded = this.round(scale, roundingMode);
    if (scale === 0) {
      return rounded.toString();
    }
    const sign = rounded.coeff < 0n ? "-" : "";
    const absCoeff = rounded.coeff < 0n ? -rounded.coeff : rounded.coeff;
    const padded = absCoeff.toString().padStart(rounded.scale + 1, "0");
    const intPart = padded.slice(0, padded.length - rounded.scale);
    const fracPart = padded.slice(padded.length - rounded.scale).padEnd(scale, "0");
    return `${sign}${intPart}.${fracPart}`;
  }

  toString(): string {
    if (this.coeff === 0n) {
      return "0";
    }
    const sign = this.coeff < 0n ? "-" : "";
    const absStr = (this.coeff < 0n ? -this.coeff : this.coeff).toString();
    if (this.scale === 0) {
      return `${sign}${absStr}`;
    }
    const padded = absStr.padStart(this.scale + 1, "0");
    const intPart = padded.slice(0, padded.length - this.scale);
    const fracPart = padded.slice(padded.length - this.scale);
    return `${sign}${intPart}.${fracPart}`;
  }

  toJSON(): string {
    return this.toString();
  }

  static sum(values: readonly DecimalInput[]): Decimal {
    let acc = new Decimal(0);
    for (const v of values) {
      acc = acc.add(v);
    }
    return acc;
  }

  static min(values: readonly DecimalInput[]): Decimal {
    const first = values[0];
    if (first === undefined) {
      throw new Error("Decimal.min requires at least one value");
    }
    let current = new Decimal(first);
    for (let i = 1; i < values.length; i += 1) {
      const val = values[i];
      if (val === undefined) continue;
      const candidate = new Decimal(val);
      if (candidate.lt(current)) {
        current = candidate;
      }
    }
    return current;
  }

  static max(values: readonly DecimalInput[]): Decimal {
    const first = values[0];
    if (first === undefined) {
      throw new Error("Decimal.max requires at least one value");
    }
    let current = new Decimal(first);
    for (let i = 1; i < values.length; i += 1) {
      const val = values[i];
      if (val === undefined) continue;
      const candidate = new Decimal(val);
      if (candidate.gt(current)) {
        current = candidate;
      }
    }
    return current;
  }
}

export function decimal(value: DecimalInput): Decimal {
  return value instanceof Decimal ? value : new Decimal(value);
}
