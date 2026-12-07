import {
  type AllowedAppIconMimeType,
  type AppIconConfig,
  AppIconConfigSchema,
  MAX_APP_ICON_BYTES,
} from "@erp/shared";
import { MetadataError } from "./errors.js";

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function matchesMagicBytes(bytes: Buffer, mimeType: AllowedAppIconMimeType): boolean {
  switch (mimeType) {
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
        bytes.subarray(8, 12).toString("ascii") === "WEBP"
      );
  }
}

export function validateAppIconConfig(raw: AppIconConfig | null | undefined): AppIconConfig | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  const parsed = AppIconConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.message).join("; ");
    throw new MetadataError("INVALID_INPUT", msg);
  }

  const config = parsed.data;
  if (config.kind === "preset") {
    return config;
  }

  const cleaned = config.dataBase64.replace(/\s+/g, "");
  if (cleaned.length === 0 || cleaned.length % 4 !== 0 || !BASE64_PATTERN.test(cleaned)) {
    throw new MetadataError("INVALID_INPUT", "Invalid base64 encoding for app icon");
  }

  const bytes = Buffer.from(cleaned, "base64");
  if (bytes.length === 0) {
    throw new MetadataError("INVALID_INPUT", "App icon image is empty");
  }
  if (bytes.length > MAX_APP_ICON_BYTES) {
    throw new MetadataError("INVALID_INPUT", "App icon exceeds maximum size of 256 KB");
  }

  // Explicitly reject SVG or XML payloads regardless of declared mimeType
  const headText = bytes.subarray(0, 256).toString("utf8").trimStart().toLowerCase();
  if (headText.startsWith("<svg") || headText.startsWith("<?xml") || headText.includes("<svg")) {
    throw new MetadataError("INVALID_INPUT", "SVG images are not allowed for app icons");
  }

  if (!matchesMagicBytes(bytes, config.mimeType)) {
    throw new MetadataError(
      "INVALID_INPUT",
      `Uploaded icon bytes do not match declared MIME type "${config.mimeType}"`,
    );
  }

  return {
    kind: "upload",
    mimeType: config.mimeType,
    dataBase64: cleaned,
    ...(config.bgColor !== undefined ? { bgColor: config.bgColor } : {}),
  };
}

export function parseStoredIconConfig(raw: unknown): AppIconConfig | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = AppIconConfigSchema.safeParse(obj);
  return parsed.success ? parsed.data : null;
}
