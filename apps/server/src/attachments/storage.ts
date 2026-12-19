import { createReadStream } from "node:fs";
import { access, mkdir, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { AttachmentError } from "./errors.js";

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export interface StorageKeyParts {
  dbName?: string;
  appId: string;
  modelId: string;
  attachmentId: string;
}

export interface AttachmentStorage {
  readonly driver: "local" | "s3";
  put(parts: StorageKeyParts, buffer: Buffer, mimeType: string): Promise<string>;
  getStream(storageKey: string): Promise<Readable>;
  delete(storageKey: string): Promise<void>;
  deletePrefix?(dbName: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}

function validateSegment(segment: string, label: string): string {
  if (!SAFE_SEGMENT_RE.test(segment)) {
    throw new AttachmentError("INVALID_INPUT", `Invalid attachment ${label} segment`);
  }
  return segment;
}

export function buildStorageKey(parts: StorageKeyParts): string {
  const appId = validateSegment(parts.appId, "appId");
  const modelId = validateSegment(parts.modelId, "modelId");
  const attachmentId = validateSegment(parts.attachmentId, "attachmentId");
  if (parts.dbName !== undefined && parts.dbName.length > 0) {
    const dbName = validateSegment(parts.dbName, "dbName");
    return `${dbName}/${appId}/${modelId}/${attachmentId}`;
  }
  return `${appId}/${modelId}/${attachmentId}`;
}

function parseStorageKey(storageKey: string): string[] {
  const segments = storageKey.split("/");
  if (segments.length === 3) {
    const [appId, modelId, attachmentId] = segments;
    if (!appId || !modelId || !attachmentId) {
      throw new AttachmentError("INVALID_INPUT", "Invalid attachment storage key");
    }
    return [
      validateSegment(appId, "appId"),
      validateSegment(modelId, "modelId"),
      validateSegment(attachmentId, "attachmentId"),
    ];
  }
  if (segments.length === 4) {
    const [dbName, appId, modelId, attachmentId] = segments;
    if (!dbName || !appId || !modelId || !attachmentId) {
      throw new AttachmentError("INVALID_INPUT", "Invalid attachment storage key");
    }
    return [
      validateSegment(dbName, "dbName"),
      validateSegment(appId, "appId"),
      validateSegment(modelId, "modelId"),
      validateSegment(attachmentId, "attachmentId"),
    ];
  }
  throw new AttachmentError("INVALID_INPUT", "Invalid attachment storage key");
}

export class LocalDiskStorage implements AttachmentStorage {
  public readonly driver = "local" as const;
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveSafePath(storageKey: string): string {
    const segments = parseStorageKey(storageKey);
    const target = path.resolve(this.rootDir, ...segments);
    if (!target.startsWith(`${this.rootDir}${path.sep}`)) {
      throw new AttachmentError("INVALID_INPUT", "Invalid attachment storage path");
    }
    return target;
  }

  async put(parts: StorageKeyParts, buffer: Buffer): Promise<string> {
    const storageKey = buildStorageKey(parts);
    const targetPath = this.resolveSafePath(storageKey);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, buffer);
    return storageKey;
  }

  async getStream(storageKey: string): Promise<Readable> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await access(targetPath);
    } catch {
      throw new AttachmentError("ATTACHMENT_NOT_FOUND", "Attachment file not found");
    }
    return createReadStream(targetPath);
  }

  async delete(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await unlink(targetPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return;
      }
      throw err;
    }
  }

  async deletePrefix(dbName: string): Promise<void> {
    const safeDbName = validateSegment(dbName, "dbName");
    const targetDir = path.resolve(this.rootDir, safeDbName);
    if (!targetDir.startsWith(`${this.rootDir}${path.sep}`)) {
      throw new AttachmentError("INVALID_INPUT", "Invalid attachment storage path");
    }
    await rm(targetDir, { recursive: true, force: true });
  }

  async exists(storageKey: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await access(targetPath);
      return true;
    } catch {
      return false;
    }
  }
}

export interface S3ClientLike {
  send(command: GetObjectCommand): Promise<{ Body?: unknown }>;
  send(command: ListObjectsV2Command): Promise<{
    Contents?: Array<{ Key?: string }>;
    IsTruncated?: boolean;
    NextContinuationToken?: string;
  }>;
  send(command: PutObjectCommand | DeleteObjectCommand | HeadObjectCommand): Promise<unknown>;
}

export interface S3StorageOptions {
  bucket: string;
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  client?: S3ClientLike;
}

function toNodeReadable(body: unknown): Readable {
  if (body instanceof Readable) {
    return body;
  }
  if (body && typeof body === "object") {
    const maybeTransform = body as { transformToByteArray?: () => Promise<Uint8Array> };
    if (typeof maybeTransform.transformToByteArray === "function") {
      const fn = maybeTransform.transformToByteArray.bind(body);
      return Readable.from(
        (async function* () {
          yield Buffer.from(await fn());
        })(),
      );
    }
    if (Symbol.asyncIterator in body) {
      return Readable.from(body as AsyncIterable<Uint8Array | string>);
    }
  }
  throw new AttachmentError("ATTACHMENT_NOT_FOUND", "Attachment body stream unavailable");
}

function isS3NotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const record = err as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return (
    record.name === "NotFound" ||
    record.name === "NoSuchKey" ||
    record.$metadata?.httpStatusCode === 404
  );
}

export class S3Storage implements AttachmentStorage {
  public readonly driver = "s3" as const;
  private readonly bucket: string;
  private readonly client: S3ClientLike;

  constructor(options: S3StorageOptions) {
    this.bucket = options.bucket;
    if (options.client) {
      this.client = options.client;
    } else {
      this.client = new S3Client({
        region: options.region ?? "us-east-1",
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        forcePathStyle: options.forcePathStyle ?? true,
        ...(options.accessKeyId && options.secretAccessKey
          ? {
              credentials: {
                accessKeyId: options.accessKeyId,
                secretAccessKey: options.secretAccessKey,
              },
            }
          : {}),
      });
    }
  }

  async put(parts: StorageKeyParts, buffer: Buffer, mimeType: string): Promise<string> {
    const storageKey = buildStorageKey(parts);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        Body: buffer,
        ContentType: mimeType,
      }),
    );
    return storageKey;
  }

  async getStream(storageKey: string): Promise<Readable> {
    parseStorageKey(storageKey);
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
        }),
      );
      if (!res.Body) {
        throw new AttachmentError("ATTACHMENT_NOT_FOUND", "Attachment file not found");
      }
      return toNodeReadable(res.Body);
    } catch (err) {
      if (isS3NotFoundError(err)) {
        throw new AttachmentError("ATTACHMENT_NOT_FOUND", "Attachment file not found");
      }
      throw err;
    }
  }

  async delete(storageKey: string): Promise<void> {
    parseStorageKey(storageKey);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      }),
    );
  }

  async deletePrefix(dbName: string): Promise<void> {
    const safeDbName = validateSegment(dbName, "dbName");
    const prefix = `${safeDbName}/`;
    let continuationToken: string | undefined;
    do {
      const listed = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
        }),
      );
      const objects = listed.Contents ?? [];
      for (const obj of objects) {
        if (obj.Key) {
          await this.client.send(
            new DeleteObjectCommand({
              Bucket: this.bucket,
              Key: obj.Key,
            }),
          );
        }
      }
      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
  }

  async exists(storageKey: string): Promise<boolean> {
    parseStorageKey(storageKey);
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
        }),
      );
      return true;
    } catch (err) {
      if (isS3NotFoundError(err)) {
        return false;
      }
      throw err;
    }
  }
}

export interface CreateAttachmentStorageOptions {
  driver?: "local" | "s3";
  localDir?: string;
  s3?: S3StorageOptions;
}

export function createAttachmentStorage(
  options: CreateAttachmentStorageOptions = {},
): AttachmentStorage {
  const driver = options.driver ?? "local";
  if (driver === "s3") {
    if (!options.s3?.bucket) {
      throw new AttachmentError("INVALID_INPUT", "S3_BUCKET is required when STORAGE_DRIVER=s3");
    }
    return new S3Storage(options.s3);
  }
  return new LocalDiskStorage(options.localDir ?? "./data/attachments");
}
