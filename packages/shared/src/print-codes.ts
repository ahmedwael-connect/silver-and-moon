/**
 * Pure-TypeScript barcode, QR Code, and ZATCA Phase-1 TLV encoders for Print Engine v2.
 * Zero external dependencies and 100% CSP-compliant (outputs inline `<svg>` elements).
 */

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = i + 1 < bytes.length ? (bytes[i + 1] ?? 0) : 0;
    const b2 = i + 2 < bytes.length ? (bytes[i + 2] ?? 0) : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >> 18) & 63];
    out += BASE64_CHARS[(triplet >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_CHARS[(triplet >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? BASE64_CHARS[triplet & 63] : "=";
  }
  return out;
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface ZatcaTlvInput {
  sellerName: string;
  vatNumber: string;
  timestamp: string;
  totalWithVat: string;
  vatTotal: string;
}

/**
 * Encodes ZATCA Phase-1 e-invoicing fields (tags 1..5) as UTF-8 TLV bytes in Base64.
 */
export function encodeZatcaTlvBase64(input: ZatcaTlvInput): string {
  const encoder = new TextEncoder();
  const fields: ReadonlyArray<readonly [number, string]> = [
    [1, input.sellerName],
    [2, input.vatNumber],
    [3, input.timestamp],
    [4, input.totalWithVat],
    [5, input.vatTotal],
  ];

  const chunks: number[] = [];
  for (const [tag, raw] of fields) {
    const encoded = encoder.encode(raw);
    if (encoded.length > 255) {
      throw new Error(`ZATCA TLV tag ${tag} exceeds maximum length of 255 UTF-8 bytes`);
    }
    chunks.push(tag, encoded.length);
    for (let i = 0; i < encoded.length; i += 1) {
      chunks.push(encoded[i] ?? 0);
    }
  }
  return bytesToBase64(Uint8Array.from(chunks));
}

// --- Code128B (ISO/IEC 15417) ---
// Each entry represents bar/space widths for values 0..106 (last entry Stop has 7 modules).
const CODE128_PATTERNS: readonly string[] = [
  "212222",
  "222122",
  "222221",
  "121223",
  "121322",
  "131222",
  "122213",
  "122312",
  "132212",
  "221213",
  "221312",
  "231212",
  "112232",
  "122132",
  "122231",
  "113222",
  "123122",
  "123221",
  "223211",
  "221132",
  "221231",
  "213212",
  "223112",
  "312131",
  "311222",
  "321122",
  "321221",
  "312212",
  "322112",
  "322211",
  "212123",
  "212321",
  "232121",
  "111323",
  "131123",
  "131321",
  "112313",
  "132113",
  "132311",
  "211313",
  "231113",
  "231311",
  "112133",
  "112331",
  "132131",
  "113123",
  "113321",
  "133121",
  "313121",
  "211331",
  "231131",
  "213113",
  "213311",
  "213131",
  "311123",
  "311321",
  "331121",
  "312113",
  "312311",
  "332111",
  "314111",
  "221411",
  "431111",
  "111224",
  "111422",
  "121124",
  "121421",
  "141122",
  "141221",
  "112214",
  "112412",
  "122114",
  "122411",
  "142112",
  "142211",
  "241211",
  "221114",
  "413111",
  "241112",
  "134111",
  "111242",
  "121142",
  "121241",
  "114212",
  "124112",
  "124211",
  "411212",
  "421112",
  "421211",
  "212141",
  "214121",
  "412121",
  "111143",
  "111341",
  "131141",
  "114113",
  "114311",
  "411113",
  "411311",
  "113141",
  "114131",
  "311141",
  "411131",
  "211412",
  "211214",
  "211232",
  "2331112",
];

const CODE128_START_B = 104;
const CODE128_STOP = 106;

export interface BarcodeSvgOptions {
  height?: number;
  showText?: boolean;
}

/**
 * Generates an inline Code128B barcode SVG for printable ASCII (32..126).
 */
export function generateCode128Svg(data: string, options?: BarcodeSvgOptions): string {
  const cleaned = data.trim();
  if (cleaned.length === 0) return "";
  if (cleaned.length > 80) {
    throw new Error("Code128 barcode data exceeds maximum length of 80 characters");
  }

  const codes: number[] = [CODE128_START_B];
  let checksum = CODE128_START_B;
  for (let i = 0; i < cleaned.length; i += 1) {
    const code = cleaned.charCodeAt(i);
    if (code < 32 || code > 126) {
      throw new Error("Code128B supports printable ASCII characters (32-126) only");
    }
    const val = code - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(CODE128_STOP);

  const height = Math.max(24, Math.min(160, Math.round(options?.height ?? 48)));
  const showText = options?.showText !== false;
  const quiet = 10;
  let x = quiet;
  const rects: string[] = [];

  for (const c of codes) {
    const pattern = CODE128_PATTERNS[c] ?? "";
    for (let i = 0; i < pattern.length; i += 1) {
      const width = Number(pattern[i] ?? "0");
      if (i % 2 === 0 && width > 0) {
        rects.push(`<rect x="${x}" y="0" width="${width}" height="${height}" fill="#000000"/>`);
      }
      x += width;
    }
  }

  const totalWidth = x + quiet;
  const totalHeight = showText ? height + 16 : height;
  const escaped = escapeXmlAttr(cleaned);
  const textEl = showText
    ? `<text x="${totalWidth / 2}" y="${height + 12}" text-anchor="middle" font-family="monospace" font-size="11" fill="#000000">${escaped}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escaped}" width="${totalWidth * 2}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}" shape-rendering="crispEdges"><rect width="${totalWidth}" height="${totalHeight}" fill="#ffffff"/>${rects.join("")}${textEl}</svg>`;
}

// --- QR Code (Byte mode, ECC Level L, Versions 1..10) ---
const QR_MAX_BYTES = 250;

interface QrVersionSpec {
  readonly version: number;
  readonly dataCodewords: number;
  readonly ecCodewordsPerBlock: number;
  readonly blocks: number;
  readonly align: readonly number[];
}

// ISO/IEC 18004 Table 9 (ECC Level L) for versions 1..10
const QR_VERSION_SPECS: readonly QrVersionSpec[] = [
  { version: 1, dataCodewords: 19, ecCodewordsPerBlock: 7, blocks: 1, align: [] },
  { version: 2, dataCodewords: 34, ecCodewordsPerBlock: 10, blocks: 1, align: [6, 18] },
  { version: 3, dataCodewords: 55, ecCodewordsPerBlock: 15, blocks: 1, align: [6, 22] },
  { version: 4, dataCodewords: 80, ecCodewordsPerBlock: 20, blocks: 1, align: [6, 26] },
  { version: 5, dataCodewords: 108, ecCodewordsPerBlock: 26, blocks: 1, align: [6, 30] },
  { version: 6, dataCodewords: 136, ecCodewordsPerBlock: 18, blocks: 2, align: [6, 34] },
  { version: 7, dataCodewords: 156, ecCodewordsPerBlock: 20, blocks: 2, align: [6, 22, 38] },
  { version: 8, dataCodewords: 194, ecCodewordsPerBlock: 24, blocks: 2, align: [6, 24, 42] },
  { version: 9, dataCodewords: 232, ecCodewordsPerBlock: 30, blocks: 2, align: [6, 26, 46] },
  { version: 10, dataCodewords: 274, ecCodewordsPerBlock: 18, blocks: 4, align: [6, 28, 50] },
];

// GF(256) with primitive polynomial 0x11d for Reed-Solomon ECC
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j += 1) {
      const p = poly[j] ?? 0;
      next[j] = (next[j] ?? 0) ^ p;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(p, root);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = (data[i] ?? 0) ^ (rem[0] ?? 0);
    for (let j = 0; j < ecCount - 1; j += 1) {
      rem[j] = rem[j + 1] ?? 0;
    }
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] = (rem[j] ?? 0) ^ gfMul(gen[j + 1] ?? 0, factor);
      }
    }
  }
  return rem;
}

function buildQrDataCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  // Byte mode indicator (0100) + length (8 bits for v1..9, 16 bits for v10+)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i] ?? 0, 8);
  }

  const maxBits = spec.dataCodewords * 8;
  const terminatorLen = Math.min(4, maxBits - bits.length);
  pushBits(0, terminatorLen);
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const out = new Uint8Array(spec.dataCodewords);
  let idx = 0;
  for (let i = 0; i < bits.length && idx < out.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) {
      b = (b << 1) | (bits[i + j] ?? 0);
    }
    out[idx] = b;
    idx += 1;
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (idx < out.length) {
    out[idx] = padBytes[padIdx % 2] ?? 0xec;
    idx += 1;
    padIdx += 1;
  }
  return out;
}

function interleaveWithEc(data: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const baseBlockLen = Math.floor(data.length / spec.blocks);
  const extraBlocks = data.length % spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let b = 0; b < spec.blocks; b += 1) {
    const len = baseBlockLen + (b >= spec.blocks - extraBlocks ? 1 : 0);
    const slice = data.subarray(offset, offset + len);
    dataBlocks.push(slice);
    ecBlocks.push(rsEncode(slice, spec.ecCodewordsPerBlock));
    offset += len;
  }

  const maxDataLen = baseBlockLen + (extraBlocks > 0 ? 1 : 0);
  const result: number[] = [];
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) result.push(block[i] ?? 0);
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (const block of ecBlocks) {
      if (i < block.length) result.push(block[i] ?? 0);
    }
  }
  return Uint8Array.from(result);
}

// BCH(15,5) format string for ECC Level L (01) + Mask 0 (000), XOR 0x5412
const FORMAT_L_MASK0 = 0x77c4;

function computeVersionInfo(version: number): number {
  let rem = version << 12;
  const poly = 0x1f25;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= poly << (i - 12);
    }
  }
  return (version << 12) | rem;
}

/**
 * Generates an inline QR Code SVG (Byte mode, ECC Level L, versions 1..10).
 */
export function generateQrSvg(data: string, sizePx = 128): string {
  if (data.length === 0) return "";
  const bytes = new TextEncoder().encode(data);
  if (bytes.length > QR_MAX_BYTES) {
    throw new Error(`QR Code data exceeds maximum length of ${QR_MAX_BYTES} UTF-8 bytes`);
  }

  const spec = QR_VERSION_SPECS.find((s) => {
    const headerBits = 4 + (s.version >= 10 ? 16 : 8);
    return bytes.length * 8 + headerBits <= s.dataCodewords * 8;
  });
  if (!spec) {
    throw new Error(`QR Code data too large for supported versions (1-10)`);
  }

  const size = 17 + spec.version * 4;
  // -1 = unset, 0 = light, 1 = dark
  const modules = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setModule = (row: number, col: number, dark: boolean, isFunc = true): void => {
    if (row < 0 || row >= size || col < 0 || col >= size) return;
    const mRow = modules[row];
    const rRow = reserved[row];
    if (mRow) mRow[col] = dark ? 1 : 0;
    if (isFunc && rRow) rRow[col] = 1;
  };

  const placeFinder = (top: number, left: number): void => {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
        const isBorder = dy === 0 || dy === 6 || dx === 0 || dx === 6;
        const isCenter = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
        setModule(r, c, inOuter && (isBorder || isCenter), true);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }

  // Alignment patterns
  const centers = spec.align;
  for (const cy of centers) {
    for (const cx of centers) {
      if (reserved[cy]?.[cx] === 1) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const isEdge = Math.abs(dy) === 2 || Math.abs(dx) === 2;
          const isCenter = dy === 0 && dx === 0;
          setModule(cy + dy, cx + dx, isEdge || isCenter, true);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      if (reserved[8]?.[i] === 0) setModule(8, i, false, true);
      if (reserved[i]?.[8] === 0) setModule(i, 8, false, true);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setModule(8, size - 1 - i, false, true);
    setModule(size - 1 - i, 8, false, true);
  }
  setModule(size - 8, 8, true, true);

  // Version info for v7..10
  if (spec.version >= 7) {
    const vInfo = computeVersionInfo(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vInfo >> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setModule(b, a, bit, true);
      setModule(a, b, bit, true);
    }
  }

  // Place data + EC bits in zigzag columns
  const dataCodewords = buildQrDataCodewords(bytes, spec);
  const stream = interleaveWithEc(dataCodewords, spec);
  let bitIdx = 0;
  const totalBits = stream.length * 8;
  let upward = true;

  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc;
        if (reserved[row]?.[c] === 1) continue;
        let bit = false;
        if (bitIdx < totalBits) {
          const byteVal = stream[bitIdx >> 3] ?? 0;
          bit = ((byteVal >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
        // Apply mask 0: (row + col) % 2 === 0
        if ((row + c) % 2 === 0) bit = !bit;
        setModule(row, c, bit, false);
      }
    }
    upward = !upward;
  }

  // Write format info (L, mask 0)
  for (let i = 0; i < 15; i += 1) {
    const bit = ((FORMAT_L_MASK0 >> i) & 1) === 1;
    // Top-left horizontal
    if (i < 6) setModule(8, i, bit, true);
    else if (i === 6) setModule(8, 7, bit, true);
    else if (i === 7) setModule(8, 8, bit, true);
    else if (i === 8) setModule(7, 8, bit, true);
    else setModule(14 - i, 8, bit, true);
    // Secondary copies
    if (i < 8) setModule(size - 1 - i, 8, bit, true);
    else setModule(8, size - 15 + i, bit, true);
  }

  const quiet = 4;
  const dim = size + quiet * 2;
  const parts: string[] = [];
  for (let r = 0; r < size; r += 1) {
    const rowArr = modules[r];
    if (!rowArr) continue;
    for (let c = 0; c < size; c += 1) {
      if (rowArr[c] === 1) {
        parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }
  const safeSize = Math.max(48, Math.min(512, Math.round(sizePx)));
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="QR Code" width="${safeSize}" height="${safeSize}" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${parts.join("")}" fill="#000000"/></svg>`;
}
