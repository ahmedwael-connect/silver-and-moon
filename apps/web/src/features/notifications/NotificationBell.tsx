import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, CheckCheck, ExternalLink } from "lucide-react";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/features/records/format";
import {
  fetchUnreadNotificationCount,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api/notifications";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import {
  formatUnreadBadge,
  getSafeNotificationLink,
  NOTIFICATION_VARIANT_DOT_CLASSES,
} from "./notifications-helpers";

export function NotificationBell(): ReactElement {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const unreadQuery = useQuery({
    queryKey: queryKeys.me.notificationsUnreadCount(),
    queryFn: ({ signal }) => fetchUnreadNotificationCount(signal),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const listQuery = useQuery({
    queryKey: queryKeys.me.notifications({ limit: 30 }),
    queryFn: ({ signal }) => listMyNotifications({ limit: 30 }, signal),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    const handleMouseDown = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [open]);

  const markReadMutation = useMutation({
    mutationFn: (notificationId: string) => markNotificationRead(notificationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.me.notificationsAll() });
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.me.notificationsAll() });
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const unreadCount = listQuery.data?.unreadCount ?? unreadQuery.data?.unreadCount ?? 0;
  const badgeText = formatUnreadBadge(unreadCount);
  const notifications = listQuery.data?.notifications ?? [];

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={
          unreadCount > 0
            ? t("notifications.bellAriaUnread", { count: unreadCount })
            : t("notifications.bellAria")
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="notification-bell-trigger"
        onClick={() => setOpen((prev) => !prev)}
        className="relative"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {badgeText !== null && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -end-0.5 -top-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-destructive-foreground"
          >
            {badgeText}
          </span>
        )}
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label={t("notifications.inboxTitle")}
          data-testid="notification-popover"
          className="absolute end-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-md border border-border bg-popover text-popover-foreground shadow-lg sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <h2 className="text-sm font-semibold">{t("notifications.inboxTitle")}</h2>
            {unreadCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="notification-mark-all-read"
                disabled={markAllReadMutation.isPending}
                onClick={() => markAllReadMutation.mutate()}
                className="h-7 gap-1 px-2 text-xs"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("notifications.markAllRead")}</span>
              </Button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto">
            {listQuery.isLoading ? (
              <div className="p-4 text-center text-sm text-muted-foreground">
                {t("common.loading")}
              </div>
            ) : notifications.length === 0 ? (
              <div
                data-testid="notification-empty"
                className="p-6 text-center text-sm text-muted-foreground"
              >
                {t("notifications.empty")}
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {notifications.map((item) => {
                  const safeLink = getSafeNotificationLink(item.linkPath);
                  const isUnread = item.readAt === null;
                  return (
                    <li
                      key={item.id}
                      data-testid={`notification-item-${item.id}`}
                      className={cn(
                        "flex items-start gap-2.5 px-3 py-2.5 text-start transition-colors",
                        isUnread ? "bg-accent/40" : "bg-popover",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                          NOTIFICATION_VARIANT_DOT_CLASSES[item.variant],
                        )}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className={cn("text-sm", isUnread ? "font-semibold" : "font-medium")}>
                            {item.title}
                          </p>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {formatDateTime(item.createdAt, undefined, i18n.language).localText}
                          </span>
                        </div>
                        {item.body && <p className="text-xs text-muted-foreground">{item.body}</p>}
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {safeLink !== null && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid={`notification-open-${item.id}`}
                              onClick={() => {
                                if (isUnread) {
                                  markReadMutation.mutate(item.id);
                                }
                                setOpen(false);
                                void navigate(safeLink);
                              }}
                              className="h-6 gap-1 px-1.5 text-xs text-primary underline-offset-4 hover:underline"
                            >
                              <span>{t("notifications.openLink")}</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </Button>
                          )}
                          {isUnread && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid={`notification-mark-read-${item.id}`}
                              disabled={markReadMutation.isPending}
                              onClick={() => markReadMutation.mutate(item.id)}
                              className="h-6 gap-1 px-1.5 text-xs"
                            >
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>{t("notifications.markRead")}</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
