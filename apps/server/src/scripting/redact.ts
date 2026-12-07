export const MAX_LOG_ENTRIES = 50;
export const MAX_LOG_MESSAGE_CHARS = 500;

const SECRET_KEY_PATTERN =
  /(?:password|secret|token|cookie|authorization|apikey|api_key|passphrase)/i;

function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (depth > 6) {
    return "[Truncated]";
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string") {
    return value.length > MAX_LOG_MESSAGE_CHARS
      ? `${value.slice(0, MAX_LOG_MESSAGE_CHARS)}...`
      : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeForLog(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeForLog(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function formatAndRedactLogArgs(args: readonly unknown[]): string {
  const rendered = args
    .map((arg) => {
      const clean = sanitizeForLog(arg);
      if (typeof clean === "string") {
        return clean;
      }
      try {
        return JSON.stringify(clean);
      } catch {
        return String(clean);
      }
    })
    .join(" ");

  return rendered.length > MAX_LOG_MESSAGE_CHARS
    ? `${rendered.slice(0, MAX_LOG_MESSAGE_CHARS)}...`
    : rendered;
}

export function scrubSecrets(text: string, secretValues: readonly string[]): string {
  if (text.length === 0 || secretValues.length === 0) {
    return text;
  }
  const unique = Array.from(new Set(secretValues.filter((s) => s.length > 0))).sort(
    (a, b) => b.length - a.length,
  );
  let out = text;
  for (const secret of unique) {
    if (out.includes(secret)) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out;
}

export function scrubScriptLogs<T extends { message: string }>(
  logs: readonly T[],
  secretValues: readonly string[],
): T[] {
  if (secretValues.length === 0) {
    return [...logs];
  }
  return logs.map((item) => ({
    ...item,
    message: scrubSecrets(item.message, secretValues),
  }));
}
