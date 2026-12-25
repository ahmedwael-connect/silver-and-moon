import { z } from "zod";
import { ChatterEmailMetaSchema, ChatterMessageKindSchema } from "./email-templates.js";
import { ApiNameSchema } from "./metadata.js";

export const DEFAULT_ACTIVITY_TYPES = [
  {
    name: "call",
    label: "Call",
    icon: "phone",
    color: "sky",
    defaultDueDays: 1,
    position: 0,
  },
  {
    name: "email",
    label: "Email",
    icon: "mail",
    color: "indigo",
    defaultDueDays: 1,
    position: 1,
  },
  {
    name: "meeting",
    label: "Meeting",
    icon: "calendar",
    color: "amber",
    defaultDueDays: 2,
    position: 2,
  },
  {
    name: "todo",
    label: "To-Do",
    icon: "check-square",
    color: "emerald",
    defaultDueDays: 3,
    position: 3,
  },
] as const;

export const ACTIVITY_TYPE_COLORS = [
  "slate",
  "sky",
  "indigo",
  "amber",
  "emerald",
  "rose",
  "violet",
] as const;

export const RECORD_ACTIVITY_STATUSES = ["open", "done", "cancelled"] as const;
export type RecordActivityStatus = (typeof RECORD_ACTIVITY_STATUSES)[number];
export const RecordActivityStatusSchema = z.enum(RECORD_ACTIVITY_STATUSES);

export const ChatterMentionSchema = z.object({
  userId: z.string().uuid(),
  displayName: z.string(),
  email: z.string().optional(),
});
export type ChatterMention = z.infer<typeof ChatterMentionSchema>;

export const ChatterMessageDtoSchema = z.object({
  id: z.string().uuid(),
  appId: z.string(),
  modelId: z.string(),
  recordId: z.string().uuid(),
  companyId: z.string().uuid().nullable(),
  authorId: z.string().nullable(),
  authorName: z.string().nullable().optional(),
  body: z.string(),
  mentions: z.array(ChatterMentionSchema),
  messageKind: ChatterMessageKindSchema.optional(),
  emailMeta: ChatterEmailMetaSchema.nullable().optional(),
  createdAt: z.string(),
});
export type ChatterMessageDto = z.infer<typeof ChatterMessageDtoSchema>;

export const ChatterTimelineItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("note"),
    id: z.string(),
    createdAt: z.string(),
    actorId: z.string().nullable(),
    actorName: z.string().nullable(),
    body: z.string(),
    mentions: z.array(ChatterMentionSchema),
    messageKind: ChatterMessageKindSchema.optional(),
    emailMeta: ChatterEmailMetaSchema.nullable().optional(),
  }),
  z.object({
    kind: z.literal("audit"),
    id: z.string(),
    createdAt: z.string(),
    actorId: z.string().nullable(),
    actorName: z.string().nullable(),
    action: z.string(),
    changedFields: z
      .record(z.string(), z.object({ old: z.unknown(), new: z.unknown() }))
      .nullable(),
  }),
]);
export type ChatterTimelineItem = z.infer<typeof ChatterTimelineItemSchema>;

export const ChatterTimelineResponseSchema = z.object({
  items: z.array(ChatterTimelineItemSchema),
  openActivityCount: z.number().int().min(0),
});
export type ChatterTimelineResponse = z.infer<typeof ChatterTimelineResponseSchema>;

export const CreateChatterNoteInputSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  mentionUserIds: z.array(z.string().uuid()).max(20).optional(),
});
export type CreateChatterNoteInput = z.infer<typeof CreateChatterNoteInputSchema>;

export const ActivityTypeDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().min(1).max(120),
  icon: z.string().min(1).max(60),
  color: z.string().min(1).max(32),
  defaultDueDays: z.number().int().min(0).max(3650),
  scriptId: z.string().nullable(),
  isDefault: z.boolean(),
  enabled: z.boolean(),
  position: z.number().int(),
  packageManaged: z.boolean().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type ActivityTypeDto = z.infer<typeof ActivityTypeDtoSchema>;

export const CatalogActivityTypeSchema = z.object({
  id: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().min(1),
  icon: z.string(),
  color: z.string(),
  defaultDueDays: z.number().int(),
  hasScript: z.boolean(),
  position: z.number().int(),
});
export type CatalogActivityType = z.infer<typeof CatalogActivityTypeSchema>;

export const CreateActivityTypeInputSchema = z.object({
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  icon: z.string().trim().min(1).max(60).default("check-square"),
  color: z.string().trim().min(1).max(32).default("slate"),
  defaultDueDays: z.number().int().min(0).max(3650).default(1),
  scriptId: z.string().min(1).nullable().optional(),
  enabled: z.boolean().default(true),
  position: z.number().int().min(0).default(10),
});
export type CreateActivityTypeInput = z.input<typeof CreateActivityTypeInputSchema>;

export const UpdateActivityTypeInputSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  icon: z.string().trim().min(1).max(60).optional(),
  color: z.string().trim().min(1).max(32).optional(),
  defaultDueDays: z.number().int().min(0).max(3650).optional(),
  scriptId: z.string().min(1).nullable().optional(),
  enabled: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});
export type UpdateActivityTypeInput = z.infer<typeof UpdateActivityTypeInputSchema>;

export const RecordActivityDtoSchema = z.object({
  id: z.string().uuid(),
  appId: z.string(),
  modelId: z.string(),
  recordId: z.string().uuid(),
  companyId: z.string().uuid().nullable(),
  activityTypeId: z.string(),
  activityTypeName: z.string(),
  activityTypeLabel: z.string(),
  summary: z.string(),
  note: z.string().nullable(),
  dueDate: z.string(),
  assignedTo: z.string().uuid().nullable(),
  assignedToName: z.string().nullable().optional(),
  status: RecordActivityStatusSchema,
  doneFeedback: z.string().nullable(),
  doneAt: z.string().nullable(),
  doneBy: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type RecordActivityDto = z.infer<typeof RecordActivityDtoSchema>;

export const CreateRecordActivityInputSchema = z.object({
  activityTypeId: z.string().min(1),
  summary: z.string().trim().min(1).max(200),
  note: z.string().trim().max(2000).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date"),
  assignedTo: z.string().uuid().nullable().optional(),
});
export type CreateRecordActivityInput = z.infer<typeof CreateRecordActivityInputSchema>;

export const CompleteRecordActivityInputSchema = z.object({
  feedback: z.string().trim().max(2000).nullable().optional(),
});
export type CompleteRecordActivityInput = z.infer<typeof CompleteRecordActivityInputSchema>;

export const MentionableUserDtoSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  email: z.string(),
});
export type MentionableUserDto = z.infer<typeof MentionableUserDtoSchema>;

export const RoleCapabilitiesDtoSchema = z.object({
  role: z.string(),
  canUseDevMode: z.boolean(),
  updatedAt: z.string().nullable().optional(),
});
export type RoleCapabilitiesDto = z.infer<typeof RoleCapabilitiesDtoSchema>;

export const UpdateRoleCapabilitiesInputSchema = z.object({
  canUseDevMode: z.boolean(),
});
export type UpdateRoleCapabilitiesInput = z.infer<typeof UpdateRoleCapabilitiesInputSchema>;

export const MyOpenActivityDtoSchema = z.object({
  id: z.string().uuid(),
  appApiName: z.string(),
  appLabel: z.string(),
  modelApiName: z.string(),
  modelLabel: z.string(),
  recordId: z.string().uuid(),
  activityTypeLabel: z.string(),
  summary: z.string(),
  dueDate: z.string(),
});
export type MyOpenActivityDto = z.infer<typeof MyOpenActivityDtoSchema>;

export const MyOpenActivityListResponseSchema = z.object({
  data: z.array(MyOpenActivityDtoSchema),
});
export type MyOpenActivityListResponse = z.infer<typeof MyOpenActivityListResponseSchema>;
