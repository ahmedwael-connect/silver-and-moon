import dns from "node:dns";
import { isIP } from "node:net";
import { IntegrationError } from "./errors.js";

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const a = parts[0] ?? 0;
  const b = parts[1] ?? 0;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function expandIpv6Groups(ip: string): number[] | null {
  const zoneIdx = ip.indexOf("%");
  const clean = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;

  // Handle trailing IPv4 dotted quad (e.g. ::ffff:127.0.0.1)
  const lastColon = clean.lastIndexOf(":");
  const tail = lastColon >= 0 ? clean.slice(lastColon + 1) : "";
  let normalized = clean;
  if (tail.includes(".")) {
    const octets = tail.split(".").map((p) => Number(p));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = (((octets[0] ?? 0) << 8) | (octets[1] ?? 0)).toString(16);
    const lo = (((octets[2] ?? 0) << 8) | (octets[3] ?? 0)).toString(16);
    normalized = `${clean.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (side === "") return [];
    const tokens = side.split(":");
    const nums: number[] = [];
    for (const tok of tokens) {
      if (!/^[0-9a-f]{1,4}$/i.test(tok)) return null;
      nums.push(Number.parseInt(tok, 16));
    }
    return nums;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0] ?? "");
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0] ?? "");
  const right = parseSide(halves[1] ?? "");
  if (!left || !right || left.length + right.length > 8) return null;
  const missing = 8 - left.length - right.length;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isBlockedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    return isBlockedIpv4(ip);
  }
  if (version === 6) {
    const groups = expandIpv6Groups(ip);
    if (!groups) return true;

    const allZero = groups.every((g) => g === 0);
    if (allZero) return true; // ::

    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
    if (isLoopback) return true; // ::1

    // IPv4-mapped IPv6 ::ffff:0:0/96
    const isV4Mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
    if (isV4Mapped) {
      const g6 = groups[6] ?? 0;
      const g7 = groups[7] ?? 0;
      const v4 = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
      return isBlockedIpv4(v4);
    }

    const first = groups[0] ?? 0;
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    return false;
  }
  return true;
}

export async function assertSafeWebhookUrl(
  rawUrl: string,
  options: { resolveDns?: boolean } = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new IntegrationError("WEBHOOK_URL_BLOCKED", "Webhook URL is invalid");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new IntegrationError(
      "WEBHOOK_URL_BLOCKED",
      "Webhook URL must use http or https protocol",
    );
  }

  const rawHost = parsed.hostname.toLowerCase();
  const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;

  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "0.0.0.0"
  ) {
    throw new IntegrationError("WEBHOOK_URL_BLOCKED", `Webhook host "${host}" is not allowed`);
  }

  if (isIP(host) !== 0) {
    if (isBlockedIp(host)) {
      throw new IntegrationError(
        "WEBHOOK_URL_BLOCKED",
        `Webhook IP "${host}" is in a blocked private or loopback range`,
      );
    }
    return parsed;
  }

  if (options.resolveDns) {
    let records: dns.LookupAddress[];
    try {
      records = await dns.promises.lookup(host, { all: true });
    } catch {
      throw new IntegrationError(
        "WEBHOOK_URL_BLOCKED",
        `Webhook host "${host}" could not be resolved`,
      );
    }
    if (records.length === 0) {
      throw new IntegrationError(
        "WEBHOOK_URL_BLOCKED",
        `Webhook host "${host}" resolved to no addresses`,
      );
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        throw new IntegrationError(
          "WEBHOOK_URL_BLOCKED",
          `Webhook host "${host}" resolved to blocked IP "${rec.address}"`,
        );
      }
    }
  }

  return parsed;
}
