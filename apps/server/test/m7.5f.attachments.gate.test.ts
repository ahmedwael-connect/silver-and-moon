import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import type { AttachmentDto, AttachmentListResponse, DataRecord } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { AttachmentError } from "../src/attachments/errors.js";
import type { MalwareScanner } from "../src/attachments/scanner.js";
import { sanitizeFilename } from "../src/attachments/service.js";
import { LocalDiskStorage, S3Storage, type S3ClientLike } from "../src/attachments/storage.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75f-admin-01";
const VIEWER_TOKEN = "test-only-dev-api-token-m75f-viewer-02";
const EDITOR_TOKEN = "test-only-dev-api-token-m75f-editor-03";
const OTHER_CO_TOKEN = "test-only-dev-api-token-m75f-otherco-04";

const VIEWER_USER_ID = "75f00001-1111-4111-8111-111111111111";
const EDITOR_USER_ID = "75f00002-2222-4222-8222-222222222222";
const OTHER_CO_USER_ID = "75f00003-3333-4333-8333-333333333333";

function buildMultipartPayload(
  filename: string,
  mimeType: string,
  content: Buffer,
): { body: Buffer; contentType: string } {
  const boundary = "----SilverMoonTestBoundary75f";
  const header = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
    "utf8",
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    body: Buffer.concat([header, content, footer]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe("M7.5f Record Attachments (D67-D74)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let tempStorageDir = "";

  let appId = "";
  let companyAId = "";
  let companyBId = "";

  const appApiName = "m75f_erp";
  const modelApiName = "expense_claim";

  let modelId = "";
  let statusFieldId = "";
  let titleFieldId = "";
  let recordAId = "";

  beforeAll(async () => {
    tempStorageDir = mkdtempSync(path.join(os.tmpdir(), "sm-m75f-attachments-"));
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: VIEWER_TOKEN, id: VIEWER_USER_ID, roles: ["viewer"] },
        { token: EDITOR_TOKEN, id: EDITOR_USER_ID, roles: ["editor"] },
        { token: OTHER_CO_TOKEN, id: OTHER_CO_USER_ID, roles: ["editor"] },
      ],
      attachmentLocalDir: tempStorageDir,
      attachmentMaxBytes: 64 * 1024,
    });

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(companiesRes.statusCode).toBe(200);
    const companies = (companiesRes.json() as { data: Array<{ id: string; code: string }> }).data;
    companyAId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(companyAId).not.toBe("");

    const createCompanyBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "BR_M75F", name: "Branch M75f" },
    });
    expect(createCompanyBRes.statusCode).toBe(201);
    companyBId = (createCompanyBRes.json() as { data: { id: string } }).data.id;

    await db
      .insertInto("_sys_users")
      .values([
        {
          id: VIEWER_USER_ID,
          email: "viewer-m75f@example.test",
          display_name: "Viewer M75f",
          password_hash: "test-hash",
          is_active: true,
        },
        {
          id: EDITOR_USER_ID,
          email: "editor-m75f@example.test",
          display_name: "Editor M75f",
          password_hash: "test-hash",
          is_active: true,
        },
        {
          id: OTHER_CO_USER_ID,
          email: "otherco-m75f@example.test",
          display_name: "OtherCo M75f",
          password_hash: "test-hash",
          is_active: true,
        },
      ])
      .execute();

    await db
      .insertInto("_sys_user_companies")
      .values([
        { user_id: VIEWER_USER_ID, company_id: companyAId, is_default: true },
        { user_id: EDITOR_USER_ID, company_id: companyAId, is_default: true },
        { user_id: OTHER_CO_USER_ID, company_id: companyBId, is_default: true },
      ])
      .execute();

    // Create app + model with softDelete + workflow
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M7.5f ERP" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Expense Claim",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "locked", label: "Locked" },
              ],
            },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const modelJson = modelRes.json() as {
      id: string;
      revision: number;
      fields: Array<{ id: string; apiName: string }>;
    };
    modelId = modelJson.id;
    titleFieldId = modelJson.fields.find((f) => f.apiName === "title")?.id ?? "";
    statusFieldId = modelJson.fields.find((f) => f.apiName === "status")?.id ?? "";
    expect(titleFieldId).not.toBe("");
    expect(statusFieldId).not.toBe("");

    // Enable softDelete on the model
    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/settings`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: modelJson.revision, softDelete: true },
    });
    expect(settingsRes.statusCode).toBe(200);

    // Configure workflow with "locked" in lockedStates
    const wfRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: ["locked"],
        enabled: true,
        transitions: [
          {
            name: "lock_claim",
            label: "Lock Claim",
            fromStates: ["draft"],
            toState: "locked",
            variant: "default",
            allowedRoles: ["editor", "admin"],
            confirm: false,
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(200);

    // Grant viewer read-only, editor read+create+update (no delete)
    const viewerPermRes = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        role: "viewer",
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(viewerPermRes.statusCode).toBe(200);

    const editorPermRes = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        role: "editor",
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: false,
      },
    });
    expect(editorPermRes.statusCode).toBe(200);

    // Create a record in Company A
    const createRecRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: { title: "Flight Receipt" },
    });
    expect(createRecRes.statusCode).toBe(201);
    recordAId = (createRecRes.json() as { data: DataRecord }).data.id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
    if (tempStorageDir) {
      rmSync(tempStorageDir, { recursive: true, force: true });
    }
  });

  it("D67: upload, list, download (headers + SHA-256 + bytes), and delete attachment round-trip on LocalDiskStorage", async () => {
    const fileBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n", "utf8");
    const expectedSha = createHash("sha256").update(fileBytes).digest("hex");
    const multipart = buildMultipartPayload("receipt-01.pdf", "application/pdf", fileBytes);

    const uploadRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": multipart.contentType,
      },
      payload: multipart.body,
    });
    expect(uploadRes.statusCode).toBe(201);
    const uploaded = uploadRes.json() as AttachmentDto;
    expect(uploaded.filename).toBe("receipt-01.pdf");
    expect(uploaded.mimeType).toBe("application/pdf");
    expect(uploaded.sizeBytes).toBe(fileBytes.byteLength);
    expect(uploaded.sha256).toBe(expectedSha);
    expect(uploaded.recordId).toBe(recordAId);

    const listRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json() as AttachmentListResponse;
    expect(listBody.data.map((item) => item.id)).toContain(uploaded.id);

    const downloadRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${uploaded.id}/download`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(downloadRes.statusCode).toBe(200);
    expect(downloadRes.headers["content-disposition"]).toBe(
      'attachment; filename="receipt-01.pdf"',
    );
    expect(downloadRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(downloadRes.headers["cache-control"]).toBe("private, no-store");
    expect(downloadRes.rawPayload.equals(fileBytes)).toBe(true);

    const deleteRes = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${uploaded.id}`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json()).toEqual({ deleted: true, id: uploaded.id });

    const listAfterDelete = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(listAfterDelete.statusCode).toBe(200);
    expect((listAfterDelete.json() as AttachmentListResponse).data).toHaveLength(0);

    const downloadAfterDelete = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${uploaded.id}/download`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(downloadAfterDelete.statusCode).toBe(404);
  });

  it("D68: upload rejects disallowed MIME (400 ATTACHMENT_TYPE_NOT_ALLOWED) and oversize payload (413 ATTACHMENT_TOO_LARGE)", async () => {
    const disallowed = buildMultipartPayload(
      "evil.html",
      "text/html",
      Buffer.from("<script>alert(1)</script>", "utf8"),
    );
    const badMimeRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": disallowed.contentType,
      },
      payload: disallowed.body,
    });
    expect(badMimeRes.statusCode).toBe(400);
    expect((badMimeRes.json() as { error: { code: string } }).error.code).toBe(
      "ATTACHMENT_TYPE_NOT_ALLOWED",
    );

    const oversize = buildMultipartPayload("huge.txt", "text/plain", Buffer.alloc(65 * 1024, "a"));
    const tooLargeRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": oversize.contentType,
      },
      payload: oversize.body,
    });
    expect(tooLargeRes.statusCode).toBe(413);
    expect((tooLargeRes.json() as { error: { code: string } }).error.code).toBe(
      "ATTACHMENT_TOO_LARGE",
    );
  });

  it("D69: filename sanitization strips path traversal/control chars/quotes and LocalDiskStorage rejects traversal IDs", async () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("..\\..\\dir\\\"bad'\u0000name\n.txt")).toBe("badname.txt");
    expect(sanitizeFilename("..")).toBe("file");
    expect(sanitizeFilename("")).toBe("file");
    expect(sanitizeFilename("a".repeat(250)).length).toBe(200);

    const storage = new LocalDiskStorage(tempStorageDir);
    await expect(
      storage.put({ appId: "../escape", modelId: "m1", attachmentId: "a1" }, Buffer.from("x")),
    ).rejects.toBeInstanceOf(AttachmentError);
    await expect(storage.getStream("app1/../../etc/passwd")).rejects.toBeInstanceOf(
      AttachmentError,
    );
  });

  it("D70: company isolation (applyCompanyScope -> cross-company 404) and role permissions (403 without update/delete)", async () => {
    const filePayload = buildMultipartPayload("note.txt", "text/plain", Buffer.from("hello"));
    const uploadRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": filePayload.contentType,
      },
      payload: filePayload.body,
    });
    expect(uploadRes.statusCode).toBe(201);
    const attId = (uploadRes.json() as AttachmentDto).id;

    // Cross-company user in Company B gets 404 on list, upload, download, delete
    const crossList = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${OTHER_CO_TOKEN}`,
        "x-company-id": companyBId,
      },
    });
    expect(crossList.statusCode).toBe(404);

    const crossUpload = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${OTHER_CO_TOKEN}`,
        "x-company-id": companyBId,
        "content-type": filePayload.contentType,
      },
      payload: filePayload.body,
    });
    expect(crossUpload.statusCode).toBe(404);

    const crossDownload = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${attId}/download`,
      headers: {
        authorization: `Bearer ${OTHER_CO_TOKEN}`,
        "x-company-id": companyBId,
      },
    });
    expect(crossDownload.statusCode).toBe(404);

    const crossDelete = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${attId}`,
      headers: {
        authorization: `Bearer ${OTHER_CO_TOKEN}`,
        "x-company-id": companyBId,
      },
    });
    expect(crossDelete.statusCode).toBe(404);

    // Viewer can list & download, but gets 403 on upload & delete
    const viewerList = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(viewerList.statusCode).toBe(200);

    const viewerUpload = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": filePayload.contentType,
      },
      payload: filePayload.body,
    });
    expect(viewerUpload.statusCode).toBe(403);

    const viewerDelete = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${attId}`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(viewerDelete.statusCode).toBe(403);

    // Clean up attachment as editor
    const cleanup = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${attId}`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(cleanup.statusCode).toBe(200);
  });

  it("D71: archived (409 RECORD_ARCHIVED) and workflow-locked (409 RECORD_STATE_LOCKED) records reject upload and delete", async () => {
    const filePayload = buildMultipartPayload("doc.txt", "text/plain", Buffer.from("doc"));
    const uploadRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": filePayload.contentType,
      },
      payload: filePayload.body,
    });
    expect(uploadRes.statusCode).toBe(201);
    const attId = (uploadRes.json() as AttachmentDto).id;

    // 1. Archive recordAId -> 409 RECORD_ARCHIVED on upload & delete
    const archiveRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/archive`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(archiveRes.statusCode).toBe(200);

    const archivedUpload = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": filePayload.contentType,
      },
      payload: filePayload.body,
    });
    expect(archivedUpload.statusCode).toBe(409);
    expect((archivedUpload.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_ARCHIVED",
    );

    const archivedDelete = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${attId}`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(archivedDelete.statusCode).toBe(409);
    expect((archivedDelete.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_ARCHIVED",
    );

    // Restore recordAId
    const restoreRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/restore`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(restoreRes.statusCode).toBe(200);

    // 2. Transition recordAId to "locked" -> 409 RECORD_STATE_LOCKED on upload & delete
    const transRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/transitions/lock_claim`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {},
    });
    expect(transRes.statusCode).toBe(200);

    const lockedUpload = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": filePayload.contentType,
      },
      payload: filePayload.body,
    });
    expect(lockedUpload.statusCode).toBe(409);
    expect((lockedUpload.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_STATE_LOCKED",
    );

    const lockedDelete = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/attachments/${attId}`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(lockedDelete.statusCode).toBe(409);
    expect((lockedDelete.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_STATE_LOCKED",
    );
  });

  it("D72: MalwareScanner rejection returns 422 ATTACHMENT_SCAN_FAILED and writes zero bytes to storage", async () => {
    const scanDir = mkdtempSync(path.join(os.tmpdir(), "sm-m75f-scan-"));
    const rejectingScanner: MalwareScanner = {
      async scan() {
        return { clean: false, reason: "EICAR signature detected" };
      },
    };
    const scanApp = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      attachmentLocalDir: scanDir,
      attachmentScanner: rejectingScanner,
    });

    try {
      const recRes = await scanApp.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: {
          authorization: `Bearer ${ADMIN_TOKEN}`,
          "x-company-id": companyAId,
        },
        payload: { title: "Scan Test" },
      });
      expect(recRes.statusCode).toBe(201);
      const recId = (recRes.json() as { data: DataRecord }).data.id;

      const payload = buildMultipartPayload("infected.txt", "text/plain", Buffer.from("EICAR"));
      const uploadRes = await scanApp.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}/${recId}/attachments`,
        headers: {
          authorization: `Bearer ${ADMIN_TOKEN}`,
          "x-company-id": companyAId,
          "content-type": payload.contentType,
        },
        payload: payload.body,
      });
      expect(uploadRes.statusCode).toBe(422);
      expect((uploadRes.json() as { error: { code: string } }).error.code).toBe(
        "ATTACHMENT_SCAN_FAILED",
      );
      expect(readdirSync(scanDir)).toHaveLength(0);
    } finally {
      await scanApp.close();
      rmSync(scanDir, { recursive: true, force: true });
    }
  });

  it("D73: S3Storage adapter exercises PutObject/GetObject/HeadObject/DeleteObject against mocked S3 client", async () => {
    const objects = new Map<string, Buffer>();
    const sentCommands: string[] = [];

    const mockClient: S3ClientLike = {
      async send(command: unknown): Promise<Record<string, unknown>> {
        if (command instanceof PutObjectCommand) {
          sentCommands.push("PutObject");
          const key = command.input.Key ?? "";
          const body = command.input.Body as Buffer;
          objects.set(key, Buffer.from(body));
          return {};
        }
        if (command instanceof HeadObjectCommand) {
          sentCommands.push("HeadObject");
          const key = command.input.Key ?? "";
          if (!objects.has(key)) {
            const err = new Error("NotFound");
            err.name = "NotFound";
            throw err;
          }
          return {};
        }
        if (command instanceof GetObjectCommand) {
          sentCommands.push("GetObject");
          const key = command.input.Key ?? "";
          const buf = objects.get(key);
          if (!buf) {
            const err = new Error("NoSuchKey");
            err.name = "NoSuchKey";
            throw err;
          }
          return { Body: Readable.from([buf]) };
        }
        if (command instanceof DeleteObjectCommand) {
          sentCommands.push("DeleteObject");
          const key = command.input.Key ?? "";
          objects.delete(key);
          return {};
        }
        throw new Error("Unexpected S3 command");
      },
    } as unknown as S3ClientLike;

    const s3 = new S3Storage({ bucket: "test-bucket", client: mockClient });
    const key = await s3.put(
      { appId: "app_1", modelId: "model_1", attachmentId: "att_1" },
      Buffer.from("s3-bytes"),
      "text/plain",
    );
    expect(key).toBe("app_1/model_1/att_1");
    expect(await s3.exists(key)).toBe(true);

    const stream = await s3.getStream(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    }
    expect(Buffer.concat(chunks).toString("utf8")).toBe("s3-bytes");

    await s3.delete(key);
    expect(await s3.exists(key)).toBe(false);
    expect(sentCommands).toEqual([
      "PutObject",
      "HeadObject",
      "GetObject",
      "DeleteObject",
      "HeadObject",
    ]);
  });

  it("D74: AttachmentDto response never exposes internal storageKey or storageDriver", async () => {
    const recRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: { title: "DTO Check" },
    });
    expect(recRes.statusCode).toBe(201);
    const recId = (recRes.json() as { data: DataRecord }).data.id;

    const payload = buildMultipartPayload("clean.csv", "text/csv", Buffer.from("a,b\n1,2\n"));
    const uploadRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": payload.contentType,
      },
      payload: payload.body,
    });
    expect(uploadRes.statusCode).toBe(201);
    const uploadRaw = uploadRes.json() as Record<string, unknown>;
    expect(uploadRaw).not.toHaveProperty("storageKey");
    expect(uploadRaw).not.toHaveProperty("storageDriver");
    expect(uploadRaw).not.toHaveProperty("storage_key");
    expect(uploadRaw).not.toHaveProperty("storage_driver");

    const listRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recId}/attachments`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(listRes.statusCode).toBe(200);
    const listRaw = listRes.json() as { data: Array<Record<string, unknown>> };
    expect(listRaw.data[0]).not.toHaveProperty("storageKey");
    expect(listRaw.data[0]).not.toHaveProperty("storageDriver");
  });
});
