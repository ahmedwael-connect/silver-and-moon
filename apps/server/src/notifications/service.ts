import {
  isSafeRelativeAppPath,
  NOTIFICATION_VARIANTS,
  type MarkAllReadResponse,
  type NotificationDto,
  type NotificationListResponse,
  type NotificationVariant,
  type SendTestEmailInput,
  type SendTestEmailResponse,
  type SmtpStatusDto,
} from "@erp/shared";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { JobService } from "../jobs/service.js";
import type { DbExecutor } from "../metadata/repository.js";
import { NotificationError } from "./errors.js";
import type { Mailer, SmtpConfig } from "./mailer.js";

const EmailAddressSchema = z.string().trim().email();

export interface SendInAppInput {
  userId?: string;
  role?: string;
  companyId?: string | null;
  title: string;
  body: string;
  variant?: NotificationVariant;
  linkPath?: string | null;
}

export interface EnqueueEmailInput {
  appId?: string;
  companyId?: string | null;
  actorId?: string | null;
  to: string;
  subject: string;
  text: string;
  html?: string;
  dedupeKey?: string;
  maxAttempts?: number;
}

function toNotificationDto(row: {
  id: string;
  user_id: string;
  company_id: string | null;
  title: string;
  body: string;
  variant: NotificationVariant;
  link_path: string | null;
  read_at: Date | null;
  created_at: Date;
}): NotificationDto {
  return {
    id: row.id,
    userId: row.user_id,
    companyId: row.company_id,
    title: row.title,
    body: row.body,
    variant: row.variant,
    linkPath: row.link_path,
    readAt: row.read_at ? row.read_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

export async function sendInAppNotification(
  executor: DbExecutor,
  input: SendInAppInput,
): Promise<number> {
  const title = input.title.trim();
  if (title.length === 0 || title.length > 200) {
    throw new NotificationError("BAD_REQUEST", "Notification title must be 1..200 characters");
  }
  const body = input.body;
  if (body.length > 4000) {
    throw new NotificationError("BAD_REQUEST", "Notification body must be <= 4000 characters");
  }
  const variant: NotificationVariant = input.variant ?? "info";
  if (!(NOTIFICATION_VARIANTS as readonly string[]).includes(variant)) {
    throw new NotificationError("BAD_REQUEST", `Invalid notification variant: ${variant}`);
  }

  let linkPath: string | null = null;
  if (input.linkPath !== undefined && input.linkPath !== null && input.linkPath !== "") {
    if (!isSafeRelativeAppPath(input.linkPath)) {
      throw new NotificationError(
        "INVALID_NOTIFICATION_LINK",
        "Notification linkPath must be a safe relative path starting with /",
      );
    }
    linkPath = input.linkPath;
  }

  const targetUserIds = new Set<string>();
  if (input.userId !== undefined && input.userId.trim().length > 0) {
    targetUserIds.add(input.userId.trim());
  } else if (input.role !== undefined && input.role.trim().length > 0) {
    const roleRows = await executor
      .selectFrom("_sys_user_roles as ur")
      .innerJoin("_sys_users as u", "u.id", "ur.user_id")
      .select(["u.id"])
      .where("ur.role", "=", input.role.trim())
      .where("u.is_active", "=", true)
      .execute();
    for (const row of roleRows) {
      targetUserIds.add(row.id);
    }
  } else {
    throw new NotificationError("BAD_REQUEST", "Either userId or role must be provided");
  }

  if (targetUserIds.size === 0) {
    return 0;
  }

  const values = Array.from(targetUserIds).map((userId) => ({
    user_id: userId,
    company_id: input.companyId ?? null,
    title,
    body,
    variant,
    link_path: linkPath,
  }));

  await executor.insertInto("_sys_notifications").values(values).execute();
  return values.length;
}

export async function enqueueEmailJob(
  executor: DbExecutor,
  input: EnqueueEmailInput,
): Promise<string> {
  const emailParsed = EmailAddressSchema.safeParse(input.to);
  if (!emailParsed.success) {
    throw new NotificationError("BAD_REQUEST", "Invalid recipient email address");
  }
  const subject = input.subject.trim();
  if (subject.length === 0 || subject.length > 200) {
    throw new NotificationError("BAD_REQUEST", "Email subject must be 1..200 characters");
  }
  const text = input.text.trim();
  if (text.length === 0 || text.length > 20000) {
    throw new NotificationError("BAD_REQUEST", "Email text must be 1..20000 characters");
  }

  const payload: Record<string, unknown> = {
    to: emailParsed.data,
    subject,
    text,
    ...(input.html !== undefined ? { html: input.html } : {}),
  };

  const res = await JobService.enqueueJob(executor, {
    kind: "email",
    appId: input.appId ?? "__system__",
    scriptId: null,
    companyId: input.companyId ?? null,
    actorId: input.actorId ?? null,
    payload,
    dedupeKey: input.dedupeKey ?? null,
    maxAttempts: input.maxAttempts ?? 3,
  });
  return res.id;
}

export class NotificationService {
  constructor(
    private readonly db: DbClient,
    _jobService: JobService,
    private readonly mailer: Mailer,
    private readonly smtpConfig: SmtpConfig,
  ) {}

  async sendInApp(executor: DbExecutor, input: SendInAppInput): Promise<number> {
    return sendInAppNotification(executor, input);
  }

  async enqueueEmail(executor: DbExecutor, input: EnqueueEmailInput): Promise<string> {
    return enqueueEmailJob(executor, input);
  }

  async listForUser(
    userId: string,
    opts?: { limit?: number; unreadOnly?: boolean },
  ): Promise<NotificationListResponse> {
    const limit = Math.min(Math.max(opts?.limit ?? 30, 1), 100);
    let query = this.db.selectFrom("_sys_notifications").selectAll().where("user_id", "=", userId);

    if (opts?.unreadOnly) {
      query = query.where("read_at", "is", null);
    }

    const [rows, unreadCount] = await Promise.all([
      query.orderBy("created_at", "desc").limit(limit).execute(),
      this.countUnread(userId),
    ]);

    return {
      notifications: rows.map(toNotificationDto),
      unreadCount,
    };
  }

  async countUnread(userId: string): Promise<number> {
    const row = await this.db
      .selectFrom("_sys_notifications")
      .select((eb) => eb.fn.countAll<string>().as("cnt"))
      .where("user_id", "=", userId)
      .where("read_at", "is", null)
      .executeTakeFirst();
    return Number(row?.cnt ?? 0);
  }

  async markRead(userId: string, notificationId: string): Promise<NotificationDto> {
    const updated = await this.db
      .updateTable("_sys_notifications")
      .set({ read_at: new Date() })
      .where("id", "=", notificationId)
      .where("user_id", "=", userId)
      .where("read_at", "is", null)
      .returningAll()
      .executeTakeFirst();

    if (updated) {
      return toNotificationDto(updated);
    }

    const existing = await this.db
      .selectFrom("_sys_notifications")
      .selectAll()
      .where("id", "=", notificationId)
      .where("user_id", "=", userId)
      .executeTakeFirst();

    if (!existing) {
      throw new NotificationError("NOTIFICATION_NOT_FOUND", "Notification not found");
    }

    return toNotificationDto(existing);
  }

  async markAllRead(userId: string): Promise<MarkAllReadResponse> {
    const rows = await this.db
      .updateTable("_sys_notifications")
      .set({ read_at: new Date() })
      .where("user_id", "=", userId)
      .where("read_at", "is", null)
      .returning(["id"])
      .execute();

    return { updatedCount: rows.length };
  }

  getSmtpStatus(): SmtpStatusDto {
    const trimmedHost = this.smtpConfig.host?.trim() ?? "";
    const configured = trimmedHost.length > 0;
    return {
      configured,
      host: configured ? trimmedHost : null,
      port: configured ? this.smtpConfig.port : null,
      secure: this.smtpConfig.secure,
      from: this.smtpConfig.from,
    };
  }

  async sendTestEmail(
    actorId: string | null,
    input: SendTestEmailInput,
  ): Promise<SendTestEmailResponse> {
    const subject = input.subject ?? "Silver & Moon — Test Email";
    const text =
      input.text ??
      "This is a test email from Silver & Moon confirming your email delivery configuration.";

    const jobId = await this.enqueueEmail(this.db, {
      appId: "__system__",
      actorId,
      to: input.to,
      subject,
      text,
      maxAttempts: 1,
    });

    try {
      const result = await this.mailer.send({
        to: input.to,
        subject,
        text,
      });

      await this.db
        .updateTable("_sys_jobs")
        .set({
          status: "completed",
          attempts: 1,
          completed_at: new Date(),
          result: JSON.stringify(result) as unknown as Record<string, unknown>,
          updated_at: new Date(),
        })
        .where("id", "=", jobId)
        .execute();

      return {
        jobId,
        delivered: true,
        mode: result.mode,
        messageId: result.messageId,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await this.db
        .updateTable("_sys_jobs")
        .set({
          status: "failed",
          attempts: 1,
          last_error: errMsg,
          updated_at: new Date(),
        })
        .where("id", "=", jobId)
        .execute();

      throw new NotificationError("EMAIL_DELIVERY_FAILED", `Email delivery failed: ${errMsg}`);
    }
  }
}
