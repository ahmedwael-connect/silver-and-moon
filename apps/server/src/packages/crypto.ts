import crypto from "node:crypto";
import {
  getSmappLicenseSigningPayload,
  getSmappSigningPayload,
  type LicenseStatus,
  type SignatureStatus,
  type SmappLicensePayload,
  type SmappLicenseToken,
  type SmappPackage,
} from "@erp/shared";
import { z } from "zod";
import { TrustedPublicKeySchema, type TrustedPublicKey } from "../config.js";
import type { PackageErrorCode } from "./errors.js";

export interface GeneratedEd25519Keypair {
  keyId: string;
  publicKeyPem: string;
  privateKeyPem: string;
}

export function generateEd25519Keypair(): GeneratedEd25519Keypair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const keyId = `pub_${crypto.createHash("sha256").update(publicKey).digest("hex").slice(0, 12)}`;
  return {
    keyId,
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
  };
}

export function getTrustedPublicKeys(override?: TrustedPublicKey[]): TrustedPublicKey[] {
  if (override !== undefined) {
    return override;
  }
  const raw = process.env.PACKAGE_TRUSTED_PUBLIC_KEYS;
  if (!raw || raw.trim() === "") {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    const res = z.array(TrustedPublicKeySchema).safeParse(parsed);
    return res.success ? res.data : [];
  } catch {
    return [];
  }
}

export interface SignSmappOptions {
  keyId: string;
  publisher: string;
  privateKeyPem: string;
  locked?: boolean;
  requiresLicense?: boolean;
  signedAt?: string;
}

export function signSmappPackage(pkg: SmappPackage, options: SignSmappOptions): SmappPackage {
  const sigMeta = {
    algorithm: "ed25519" as const,
    keyId: options.keyId,
    publisher: options.publisher,
    signedAt: options.signedAt ?? new Date().toISOString(),
    locked: options.locked ?? false,
    requiresLicense: options.requiresLicense ?? false,
  };
  const payload = getSmappSigningPayload({ ...pkg, signature: sigMeta });
  const signatureBase64 = crypto
    .sign(null, Buffer.from(payload, "utf8"), options.privateKeyPem)
    .toString("base64");

  return {
    ...pkg,
    signature: {
      ...sigMeta,
      signatureBase64,
    },
  };
}

export interface SmappSignatureVerification {
  status: SignatureStatus;
  keyId: string | null;
  publisher: string | null;
  locked: boolean;
  requiresLicense: boolean;
  errorCode?: PackageErrorCode;
  message?: string;
}

export function verifySmappPackageSignature(
  pkg: SmappPackage,
  trustedKeys: TrustedPublicKey[],
): SmappSignatureVerification {
  const sig = pkg.signature;
  if (!sig) {
    return {
      status: "unsigned",
      keyId: null,
      publisher: null,
      locked: false,
      requiresLicense: false,
    };
  }

  const trustedKey = trustedKeys.find((k) => k.keyId === sig.keyId);
  if (!trustedKey) {
    return {
      status: "untrusted_key",
      keyId: sig.keyId,
      publisher: sig.publisher,
      locked: sig.locked,
      requiresLicense: sig.requiresLicense,
      errorCode: "PACKAGE_KEY_UNTRUSTED",
      message: `Signing key "${sig.keyId}" is not in PACKAGE_TRUSTED_PUBLIC_KEYS`,
    };
  }

  if (trustedKey.publisher !== sig.publisher) {
    return {
      status: "invalid",
      keyId: sig.keyId,
      publisher: sig.publisher,
      locked: sig.locked,
      requiresLicense: sig.requiresLicense,
      errorCode: "PACKAGE_SIGNATURE_INVALID",
      message: `Package publisher "${sig.publisher}" does not match trusted key publisher "${trustedKey.publisher}"`,
    };
  }

  try {
    const payload = getSmappSigningPayload(pkg);
    const ok = crypto.verify(
      null,
      Buffer.from(payload, "utf8"),
      trustedKey.publicKeyPem,
      Buffer.from(sig.signatureBase64, "base64"),
    );
    if (!ok) {
      return {
        status: "invalid",
        keyId: sig.keyId,
        publisher: sig.publisher,
        locked: sig.locked,
        requiresLicense: sig.requiresLicense,
        errorCode: "PACKAGE_SIGNATURE_INVALID",
        message: "Package Ed25519 signature verification failed",
      };
    }
  } catch {
    return {
      status: "invalid",
      keyId: sig.keyId,
      publisher: sig.publisher,
      locked: sig.locked,
      requiresLicense: sig.requiresLicense,
      errorCode: "PACKAGE_SIGNATURE_INVALID",
      message: "Package Ed25519 signature verification failed",
    };
  }

  return {
    status: "verified",
    keyId: trustedKey.keyId,
    publisher: trustedKey.publisher,
    locked: sig.locked,
    requiresLicense: sig.requiresLicense,
  };
}

export function signLicenseToken(
  payload: SmappLicensePayload,
  options: { keyId: string; privateKeyPem: string },
): SmappLicenseToken {
  const signingPayload = getSmappLicenseSigningPayload(payload);
  const signatureBase64 = crypto
    .sign(null, Buffer.from(signingPayload, "utf8"), options.privateKeyPem)
    .toString("base64");

  return {
    ...payload,
    keyId: options.keyId,
    signatureBase64,
  };
}

export interface LicenseVerificationResult {
  status: LicenseStatus;
  errorCode?: PackageErrorCode;
  message?: string;
}

export function verifyLicenseToken(
  token: SmappLicenseToken,
  expectedAppApiName: string,
  trustedKeys: TrustedPublicKey[],
  activeCompanyCount: number,
  now: Date = new Date(),
): LicenseVerificationResult {
  if (token.appApiName !== expectedAppApiName) {
    return {
      status: "invalid",
      errorCode: "PACKAGE_LICENSE_INVALID",
      message: `License is for app "${token.appApiName}", expected "${expectedAppApiName}"`,
    };
  }

  const trustedKey = trustedKeys.find((k) => k.keyId === token.keyId);
  if (!trustedKey) {
    return {
      status: "invalid",
      errorCode: "PACKAGE_LICENSE_INVALID",
      message: `License key "${token.keyId}" is not in PACKAGE_TRUSTED_PUBLIC_KEYS`,
    };
  }

  try {
    const signingPayload = getSmappLicenseSigningPayload(token);
    const ok = crypto.verify(
      null,
      Buffer.from(signingPayload, "utf8"),
      trustedKey.publicKeyPem,
      Buffer.from(token.signatureBase64, "base64"),
    );
    if (!ok) {
      return {
        status: "invalid",
        errorCode: "PACKAGE_LICENSE_INVALID",
        message: "License Ed25519 signature verification failed",
      };
    }
  } catch {
    return {
      status: "invalid",
      errorCode: "PACKAGE_LICENSE_INVALID",
      message: "License Ed25519 signature verification failed",
    };
  }

  if (token.expiresAt !== undefined) {
    const expMs = Date.parse(token.expiresAt);
    if (!Number.isFinite(expMs) || expMs <= now.getTime()) {
      return {
        status: "expired",
        errorCode: "PACKAGE_LICENSE_EXPIRED",
        message: `License expired at ${token.expiresAt}`,
      };
    }
  }

  if (token.maxCompanies !== undefined && activeCompanyCount > token.maxCompanies) {
    return {
      status: "company_limit_exceeded",
      errorCode: "PACKAGE_LICENSE_INVALID",
      message: `Active companies (${activeCompanyCount}) exceed license maxCompanies (${token.maxCompanies})`,
    };
  }

  return { status: "valid" };
}
