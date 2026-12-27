import type {
  CatalogActivityType,
  CatalogField,
  MentionableUserDto,
  RecordActivityDto,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronLeft,
  MessageSquare,
  Paperclip,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { Mail } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SendByEmailDialog } from "@/features/records/SendByEmailDialog";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  completeRecordActivity,
  createChatterNote,
  createRecordActivity,
  deleteRecordActivity,
  fetchChatterTimeline,
  fetchMentionableUsers,
  fetchRecordActivities,
} from "@/lib/api/chatter";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { loadChatterOpen, saveChatterOpen } from "@/lib/workbench-prefs";
import {
  type ActiveMentionQuery,
  detectActiveMention,
  filterMentionableUsers,
  insertMentionIntoText,
} from "./chatter-mentions";
import { formatHistoryValue } from "./history-helpers";
import { RecordAttachmentsPanel } from "./RecordAttachmentsPanel";

export interface RecordChatterDrawerProps {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  recordUpdatedAt: string;
  fields: readonly CatalogField[];
  activityTypes: readonly CatalogActivityType[];
  canUpdate: boolean;
  isArchived: boolean;
  isLocked: boolean;
  onBeforeCompleteActivity?: (proceed: () => void) => boolean;
  onRecordRefresh?: () => void | Promise<void>;
}

type ChatterTab = "log" | "activities" | "attachments";

function addUtcDays(days: number): string {
  const now = new Date();
  const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days));
  return utc.toISOString().slice(0, 10);
}

export function RecordChatterDrawer({
  companyCode,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  recordUpdatedAt,
  fields,
  activityTypes,
  canUpdate,
  isArchived,
  isLocked,
  onBeforeCompleteActivity,
  onRecordRefresh,
}: RecordChatterDrawerProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState<boolean>(() => loadChatterOpen());
  const setOpenPersisted = (next: boolean | ((prev: boolean) => boolean)): void => {
    setOpen((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      saveChatterOpen(value);
      return value;
    });
  };
  const [activeTab, setActiveTab] = useState<ChatterTab>("log");
  const [sendEmailOpen, setSendEmailOpen] = useState(false);
  const [isPulsing, setIsPulsing] = useState(false);
  const prevUpdatedAtRef = useRef<string>(recordUpdatedAt);

  // Note & @mention state
  const [noteBody, setNoteBody] = useState("");
  const [selectedMentionIds, setSelectedMentionIds] = useState<string[]>([]);
  const [activeMention, setActiveMention] = useState<ActiveMentionQuery | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Activity schedule form state
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const firstType = activityTypes[0];
  const [selectedTypeId, setSelectedTypeId] = useState<string>(firstType?.id ?? "");
  const [actSummary, setActSummary] = useState("");
  const [actDueDate, setActDueDate] = useState(() => addUtcDays(firstType?.defaultDueDays ?? 1));
  const [actAssignedTo, setActAssignedTo] = useState("");
  const [actNote, setActNote] = useState("");

  // Done feedback state
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [feedbackText, setFeedbackText] = useState("");

  useEffect(() => {
    if (firstType && !selectedTypeId) {
      setSelectedTypeId(firstType.id);
      setActDueDate(addUtcDays(firstType.defaultDueDays));
    }
  }, [firstType, selectedTypeId]);

  // Pulse handle and refresh timeline when record updates after initial mount
  useEffect(() => {
    if (prevUpdatedAtRef.current !== recordUpdatedAt) {
      prevUpdatedAtRef.current = recordUpdatedAt;
      setIsPulsing(true);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.data.chatter(companyCode, appApiName, modelApiName, recordId),
      });
      const timer = window.setTimeout(() => setIsPulsing(false), 2500);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [recordUpdatedAt, queryClient, companyCode, appApiName, modelApiName, recordId]);

  const timelineQuery = useQuery({
    queryKey: queryKeys.data.chatter(companyCode, appApiName, modelApiName, recordId),
    queryFn: ({ signal }) =>
      fetchChatterTimeline(appApiName, modelApiName, recordId, companyId, signal),
  });

  const activitiesQuery = useQuery({
    queryKey: queryKeys.data.activities(companyCode, appApiName, modelApiName, recordId),
    queryFn: ({ signal }) =>
      fetchRecordActivities(appApiName, modelApiName, recordId, companyId, signal),
    enabled: open && activeTab === "activities",
  });

  const mentionableQuery = useQuery({
    queryKey: queryKeys.data.mentionableUsers(companyCode),
    queryFn: ({ signal }) => fetchMentionableUsers(companyId, signal),
    enabled: open,
  });

  const invalidateChatter = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.data.chatter(companyCode, appApiName, modelApiName, recordId),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.data.activities(companyCode, appApiName, modelApiName, recordId),
      }),
    ]);
  };

  const triggerPulse = (): void => {
    setIsPulsing(true);
    window.setTimeout(() => setIsPulsing(false), 2500);
  };

  const noteMutation = useMutation({
    mutationFn: () =>
      createChatterNote(
        appApiName,
        modelApiName,
        recordId,
        {
          body: noteBody.trim(),
          mentionUserIds: selectedMentionIds,
        },
        companyId,
      ),
    onSuccess: async () => {
      setNoteBody("");
      setSelectedMentionIds([]);
      setActiveMention(null);
      await invalidateChatter();
      triggerPulse();
      toast.success(t("chatter.notePostedToast"));
    },
    onError: (err) => toast.error(getErrorMessage(t, err)),
  });

  const createActivityMutation = useMutation({
    mutationFn: () =>
      createRecordActivity(
        appApiName,
        modelApiName,
        recordId,
        {
          activityTypeId: selectedTypeId,
          summary: actSummary.trim(),
          dueDate: actDueDate,
          assignedTo: actAssignedTo || null,
          note: actNote.trim() || null,
        },
        companyId,
      ),
    onSuccess: async () => {
      setScheduleOpen(false);
      setActSummary("");
      setActNote("");
      setActAssignedTo("");
      await invalidateChatter();
      triggerPulse();
      toast.success(t("chatter.activityScheduledToast"));
    },
    onError: (err) => toast.error(getErrorMessage(t, err)),
  });

  const completeMutation = useMutation({
    mutationFn: (payload: { activityId: string; feedback: string }) =>
      completeRecordActivity(
        appApiName,
        modelApiName,
        recordId,
        payload.activityId,
        { feedback: payload.feedback.trim() || null },
        companyId,
      ),
    onSuccess: async () => {
      setCompletingId(null);
      setFeedbackText("");
      await invalidateChatter();
      if (onRecordRefresh) {
        await onRecordRefresh();
      }
      triggerPulse();
      toast.success(t("chatter.activityDoneToast"));
    },
    onError: (err) => toast.error(getErrorMessage(t, err)),
  });

  const deleteActivityMutation = useMutation({
    mutationFn: (activityId: string) =>
      deleteRecordActivity(appApiName, modelApiName, recordId, activityId, companyId),
    onSuccess: async () => {
      await invalidateChatter();
      toast.success(t("chatter.activityDeletedToast"));
    },
    onError: (err) => toast.error(getErrorMessage(t, err)),
  });

  const fieldMap = useMemo(() => {
    const map = new Map<string, CatalogField>();
    for (const f of fields) {
      map.set(f.apiName, f);
    }
    return map;
  }, [fields]);

  const mentionCandidates = useMemo(() => {
    if (!activeMention) return [];
    return filterMentionableUsers(mentionableQuery.data ?? [], activeMention.query);
  }, [activeMention, mentionableQuery.data]);

  const handleSelectMention = (user: MentionableUserDto): void => {
    if (!activeMention) return;
    const { nextText, nextCursorPos } = insertMentionIntoText(noteBody, activeMention, user);
    setNoteBody(nextText);
    setSelectedMentionIds((prev) => (prev.includes(user.id) ? prev : [...prev, user.id]));
    setActiveMention(null);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(nextCursorPos, nextCursorPos);
    });
  };

  const handleNoteSubmit = (e: FormEvent): void => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    noteMutation.mutate();
  };

  const handleActivitySubmit = (e: FormEvent): void => {
    e.preventDefault();
    if (!selectedTypeId || !actSummary.trim() || !actDueDate) return;
    createActivityMutation.mutate();
  };

  const openActivityCount = timelineQuery.data?.openActivityCount ?? 0;
  const timelineItems = timelineQuery.data?.items ?? [];
  const chatterBadgeCount = Math.max(timelineItems.length, openActivityCount);
  const activities: RecordActivityDto[] = activitiesQuery.data ?? [];
  const mentionableUsers = mentionableQuery.data ?? [];

  return (
    <>
      {/* Trailing-edge collapsed handle */}
      <button
        type="button"
        data-testid="chatter-drawer-toggle"
        data-pulse={isPulsing ? "true" : "false"}
        aria-expanded={open}
        onClick={() => setOpenPersisted((v) => !v)}
        className={cn(
          "fixed end-0 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-1.5 rounded-s-lg border border-e-0 border-border bg-card/95 px-2 py-3 shadow-md backdrop-blur transition-all hover:bg-accent",
          open && "lg:hidden",
          isPulsing && "ring-2 ring-primary animate-pulse",
        )}
      >
        <span className="sr-only">{t("chatter.toggleDrawer")}</span>
        <ChevronLeft
          className={cn(
            "h-4 w-4 transition-transform rtl:rotate-180",
            open && "rotate-180 rtl:rotate-0",
          )}
          aria-hidden="true"
        />
        <MessageSquare className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <Badge
          variant={chatterBadgeCount > 0 ? "default" : "secondary"}
          data-testid="chatter-open-count"
          className="px-1.5 py-0 text-[11px]"
        >
          {chatterBadgeCount}
        </Badge>
      </button>

      {/* Expanded side panel (docked side-by-side on lg:, overlay drawer on < lg) */}
      {open && (
        <aside
          data-testid="chatter-drawer-panel"
          aria-label={t("chatter.drawerLabel")}
          className="fixed inset-y-0 end-0 z-40 flex w-full max-w-md flex-col border-s border-border bg-card/98 shadow-2xl backdrop-blur lg:sticky lg:inset-y-auto lg:end-auto lg:top-4 lg:z-10 lg:h-[calc(100vh-7rem)] lg:w-80 xl:w-96 lg:max-w-none lg:shrink-0 lg:rounded-xl lg:border lg:shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold">{t("chatter.title")}</h2>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                data-testid="chatter-send-email-btn"
                onClick={() => setSendEmailOpen(true)}
              >
                <Mail className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                {t("records.email.sendButton")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-testid="chatter-drawer-close"
                aria-label={t("common.close")}
                onClick={() => setOpenPersisted(false)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label={t("chatter.tabsLabel")}
            className="grid grid-cols-3 border-b border-border bg-muted/40 p-1 text-xs font-medium"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "log"}
              data-testid="chatter-tab-log"
              onClick={() => setActiveTab("log")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-sm py-1.5 transition-colors",
                activeTab === "log"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground",
              )}
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("chatter.tabs.log")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "activities"}
              data-testid="chatter-tab-activities"
              onClick={() => setActiveTab("activities")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-sm py-1.5 transition-colors",
                activeTab === "activities"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground",
              )}
            >
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("chatter.tabs.activities")}</span>
              {openActivityCount > 0 && (
                <Badge variant="secondary" className="px-1 py-0 text-[10px]">
                  {openActivityCount}
                </Badge>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "attachments"}
              data-testid="chatter-tab-attachments"
              onClick={() => setActiveTab("attachments")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-sm py-1.5 transition-colors",
                activeTab === "attachments"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground",
              )}
            >
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("chatter.tabs.attachments")}</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {activeTab === "log" && (
              <div className="space-y-4">
                <form onSubmit={handleNoteSubmit} className="relative space-y-2">
                  <Label htmlFor="chatter-note-textarea" className="sr-only">
                    {t("chatter.notePlaceholder")}
                  </Label>
                  <textarea
                    ref={textareaRef}
                    id="chatter-note-textarea"
                    data-testid="chatter-note-input"
                    rows={3}
                    value={noteBody}
                    placeholder={t("chatter.notePlaceholder")}
                    onChange={(e) => {
                      const next = e.target.value;
                      setNoteBody(next);
                      const cursor = e.target.selectionStart ?? next.length;
                      setActiveMention(detectActiveMention(next, cursor));
                    }}
                    onKeyUp={(e) => {
                      const target = e.currentTarget;
                      setActiveMention(
                        detectActiveMention(target.value, target.selectionStart ?? 0),
                      );
                    }}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />

                  {activeMention && mentionCandidates.length > 0 && (
                    <div
                      data-testid="mention-autocomplete-list"
                      className="absolute start-0 end-0 z-50 max-h-48 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-md"
                    >
                      {mentionCandidates.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          data-testid={`mention-option-${u.id}`}
                          onClick={() => handleSelectMention(u)}
                          className="flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-start text-xs hover:bg-accent"
                        >
                          <span className="font-medium">{u.displayName}</span>
                          <span className="text-muted-foreground">{u.email}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      data-testid="chatter-note-submit"
                      disabled={!noteBody.trim() || noteMutation.isPending}
                    >
                      <Send className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("chatter.postNote")}</span>
                    </Button>
                  </div>
                </form>

                <div data-testid="record-history-list" className="space-y-3">
                  {timelineQuery.isLoading ? (
                    <p
                      data-testid="chatter-timeline-loading"
                      className="text-center text-xs text-muted-foreground"
                    >
                      {t("common.loading")}
                    </p>
                  ) : timelineQuery.isError ? (
                    <p
                      role="alert"
                      data-testid="chatter-timeline-error"
                      className="text-center text-xs text-destructive"
                    >
                      {t("chatter.timelineError")}
                    </p>
                  ) : timelineItems.length === 0 ? (
                    <p className="text-center text-xs text-muted-foreground">
                      {t("chatter.emptyTimeline")}
                    </p>
                  ) : (
                    timelineItems.map((item) => (
                      <div
                        key={`${item.kind}-${item.id}`}
                        data-testid={
                          item.kind === "audit"
                            ? `history-entry-${item.action}`
                            : `chatter-note-${item.id}`
                        }
                        className="rounded-md border border-border bg-card p-3 text-xs"
                      >
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            {item.actorName ?? t("chatter.systemActor")}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {new Date(item.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {item.kind === "note" ? (
                          item.messageKind === "email" && item.emailMeta ? (
                            <div
                              className="space-y-1.5"
                              data-testid={`chatter-email-entry-${item.id}`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                                  <Mail className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                                  <span>{item.emailMeta.subject}</span>
                                </span>
                                <span
                                  data-testid="chatter-email-status-badge"
                                  className={
                                    item.emailMeta.status === "sent"
                                      ? "rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                                      : item.emailMeta.status === "failed"
                                        ? "rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-800 dark:bg-rose-950 dark:text-rose-200"
                                        : "rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                                  }
                                >
                                  {t(`records.email.status.${item.emailMeta.status}`)}
                                </span>
                              </div>
                              <p className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                                <span className="font-medium">{t("records.email.to")}</span>
                                <span>{item.emailMeta.to}</span>
                              </p>
                              {item.emailMeta.attachments.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {item.emailMeta.attachments.map((att, idx) => (
                                    <span
                                      key={`${att.filename}-${idx}`}
                                      className="inline-flex items-center gap-1 rounded border bg-muted/50 px-1.5 py-0.5 text-[11px] text-foreground"
                                    >
                                      <Paperclip className="h-3 w-3" aria-hidden="true" />
                                      <span>{att.filename}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                              {item.emailMeta.error && (
                                <p className="text-xs text-destructive">{item.emailMeta.error}</p>
                              )}
                            </div>
                          ) : (
                            <p className="whitespace-pre-wrap text-sm text-foreground">
                              {item.body}
                            </p>
                          )
                        ) : (
                          <div className="space-y-1 text-muted-foreground">
                            <p className="font-medium text-foreground">
                              {t(`history.actions.${item.action}`, { defaultValue: item.action })}
                            </p>
                            {item.changedFields &&
                              Object.entries(item.changedFields).map(([fieldKey, diff]) => {
                                const catalogField = fieldMap.get(fieldKey);
                                const boolLabels = {
                                  trueLabel: t("common.yes"),
                                  falseLabel: t("common.no"),
                                };
                                return (
                                  <div
                                    key={fieldKey}
                                    data-testid={`history-diff-${fieldKey}`}
                                    className="flex flex-wrap gap-1 text-[11px]"
                                  >
                                    <span className="font-medium">
                                      {catalogField?.label ?? fieldKey}
                                    </span>
                                    <span className="line-through">
                                      {formatHistoryValue(diff.old, catalogField, "—", boolLabels)}
                                    </span>
                                    <ArrowRight
                                      className="h-3 w-3 shrink-0 rtl:rotate-180"
                                      aria-hidden="true"
                                    />
                                    <span className="text-foreground">
                                      {formatHistoryValue(diff.new, catalogField, "—", boolLabels)}
                                    </span>
                                  </div>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === "activities" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t("chatter.activitiesCount", { count: activities.length })}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="schedule-activity-btn"
                    onClick={() => setScheduleOpen((v) => !v)}
                  >
                    <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("chatter.scheduleActivity")}</span>
                  </Button>
                </div>

                {scheduleOpen && (
                  <form
                    onSubmit={handleActivitySubmit}
                    data-testid="schedule-activity-form"
                    className="space-y-3 rounded-md border border-border bg-muted/30 p-3"
                  >
                    <div className="space-y-1">
                      <Label htmlFor="act-type-select" className="text-xs">
                        {t("chatter.activityFields.type")}
                      </Label>
                      <select
                        id="act-type-select"
                        data-testid="activity-type-select"
                        value={selectedTypeId}
                        disabled={activityTypes.length === 0}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedTypeId(nextId);
                          const found = activityTypes.find((at) => at.id === nextId);
                          if (found) {
                            setActDueDate(addUtcDays(found.defaultDueDays));
                          }
                        }}
                        className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
                      >
                        {activityTypes.map((at) => (
                          <option key={at.id} value={at.id}>
                            {at.label}
                          </option>
                        ))}
                      </select>
                      {activityTypes.length === 0 && (
                        <p
                          role="status"
                          data-testid="activity-no-types-hint"
                          className="text-[11px] text-amber-600 dark:text-amber-400"
                        >
                          {t("chatter.noActivityTypesHint")}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="act-summary" className="text-xs">
                        {t("chatter.activityFields.summary")}
                      </Label>
                      <Input
                        id="act-summary"
                        data-testid="activity-summary-input"
                        value={actSummary}
                        onChange={(e) => setActSummary(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label htmlFor="act-due" className="text-xs">
                          {t("chatter.activityFields.dueDate")}
                        </Label>
                        <Input
                          id="act-due"
                          type="date"
                          data-testid="activity-due-date-input"
                          value={actDueDate}
                          onChange={(e) => setActDueDate(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="act-assigned" className="text-xs">
                          {t("chatter.activityFields.assignedTo")}
                        </Label>
                        <select
                          id="act-assigned"
                          data-testid="activity-assigned-select"
                          value={actAssignedTo}
                          onChange={(e) => setActAssignedTo(e.target.value)}
                          className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="">{t("chatter.unassigned")}</option>
                          {mentionableUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.displayName}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="act-note" className="text-xs">
                        {t("chatter.activityFields.note")}
                      </Label>
                      <textarea
                        id="act-note"
                        rows={2}
                        data-testid="activity-note-input"
                        value={actNote}
                        onChange={(e) => setActNote(e.target.value)}
                        className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setScheduleOpen(false)}
                      >
                        {t("common.cancel")}
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        data-testid="activity-submit-btn"
                        disabled={
                          !selectedTypeId || !actSummary.trim() || createActivityMutation.isPending
                        }
                      >
                        {t("common.save")}
                      </Button>
                    </div>
                  </form>
                )}

                <div className="space-y-2">
                  {activitiesQuery.isLoading ? (
                    <p
                      data-testid="chatter-activities-loading"
                      className="text-center text-xs text-muted-foreground"
                    >
                      {t("common.loading")}
                    </p>
                  ) : activitiesQuery.isError ? (
                    <p
                      role="alert"
                      data-testid="chatter-activities-error"
                      className="text-center text-xs text-destructive"
                    >
                      {t("chatter.activitiesError")}
                    </p>
                  ) : activities.length === 0 ? (
                    <p className="text-center text-xs text-muted-foreground">
                      {t("chatter.emptyActivities")}
                    </p>
                  ) : (
                    activities.map((act) => (
                      <div
                        key={act.id}
                        data-testid={`activity-card-${act.id}`}
                        className={cn(
                          "rounded-md border border-border p-3 text-xs",
                          act.status === "done" && "bg-muted/40 opacity-80",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <Badge variant="outline" className="text-[10px]">
                                {act.activityTypeLabel}
                              </Badge>
                              <span className="font-semibold">{act.summary}</span>
                            </div>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              {t("chatter.dueOn", { date: act.dueDate })}
                              {act.assignedToName ? ` · ${act.assignedToName}` : ""}
                            </p>
                            {act.note && <p className="mt-1 text-foreground">{act.note}</p>}
                            {act.doneFeedback && (
                              <p className="mt-1 italic text-muted-foreground">
                                {act.doneFeedback}
                              </p>
                            )}
                          </div>
                          {act.status === "open" && (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                data-testid={`activity-done-btn-${act.id}`}
                                aria-label={t("chatter.markDone")}
                                onClick={() => {
                                  setCompletingId(act.id);
                                  setFeedbackText("");
                                }}
                              >
                                <Check
                                  className="h-3.5 w-3.5 text-emerald-600"
                                  aria-hidden="true"
                                />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                data-testid={`activity-delete-btn-${act.id}`}
                                aria-label={t("common.delete")}
                                onClick={() => deleteActivityMutation.mutate(act.id)}
                              >
                                <Trash2
                                  className="h-3.5 w-3.5 text-destructive"
                                  aria-hidden="true"
                                />
                              </Button>
                            </div>
                          )}
                        </div>

                        {completingId === act.id && (
                          <div className="mt-2 space-y-2 border-t border-border pt-2">
                            <Input
                              data-testid={`activity-feedback-input-${act.id}`}
                              placeholder={t("chatter.doneFeedbackPlaceholder")}
                              value={feedbackText}
                              onChange={(e) => setFeedbackText(e.target.value)}
                              className="h-8 text-xs"
                            />
                            <div className="flex justify-end gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setCompletingId(null)}
                              >
                                {t("common.cancel")}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                data-testid={`activity-confirm-done-btn-${act.id}`}
                                disabled={completeMutation.isPending}
                                onClick={() => {
                                  const proceed = (): void => {
                                    completeMutation.mutate({
                                      activityId: act.id,
                                      feedback: feedbackText,
                                    });
                                  };
                                  if (
                                    onBeforeCompleteActivity &&
                                    !onBeforeCompleteActivity(proceed)
                                  ) {
                                    return;
                                  }
                                  proceed();
                                }}
                              >
                                {t("chatter.markDone")}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === "attachments" && (
              <RecordAttachmentsPanel
                companyCode={companyCode}
                companyId={companyId}
                appApiName={appApiName}
                modelApiName={modelApiName}
                recordId={recordId}
                canUpdate={canUpdate}
                isArchived={isArchived}
                isLocked={isLocked}
              />
            )}
          </div>
        </aside>
      )}
      <SendByEmailDialog
        open={sendEmailOpen}
        onOpenChange={setSendEmailOpen}
        companyId={companyId}
        appApiName={appApiName}
        modelApiName={modelApiName}
        recordId={recordId}
        onSent={() => {
          void timelineQuery.refetch();
          onRecordRefresh?.();
        }}
      />
    </>
  );
}
