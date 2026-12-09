import type { AdminRoleSummary } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus, Shield } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBlocker } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { NewRoleDialog } from "@/features/settings/NewRoleDialog";
import {
  countMatrixChanges,
  EMPTY_PERMISSION_FLAGS,
  type PermissionAction,
  type RoleMatrixMap,
  toggleRolePermission,
} from "@/features/settings/role-matrix";
import {
  fetchMetaPermissions,
  listAdminRoles,
  listRoleCapabilities,
  replaceRolePermissions,
  updateRoleCapabilities,
} from "@/lib/api/admin";
import { fetchMetaOverview } from "@/lib/api/meta";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

export function SettingsRolesPage(): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { setFormDirty } = useUnsavedChanges();

  const rolesQuery = useQuery({
    queryKey: queryKeys.admin.roles(),
    queryFn: ({ signal }) => listAdminRoles(signal),
  });
  const overviewQuery = useQuery({
    queryKey: queryKeys.meta.overview(),
    queryFn: ({ signal }) => fetchMetaOverview(signal),
  });
  const permsQuery = useQuery({
    queryKey: queryKeys.meta.permissions(),
    queryFn: ({ signal }) => fetchMetaPermissions(signal),
  });
  const capabilitiesQuery = useQuery({
    queryKey: queryKeys.admin.roleCapabilities(),
    queryFn: ({ signal }) => listRoleCapabilities(signal),
  });

  const [draftRoles, setDraftRoles] = useState<string[]>([]);
  const [selectedRole, setSelectedRole] = useState<string>("admin");
  const [draftMatrix, setDraftMatrix] = useState<RoleMatrixMap>({});
  const [newRoleOpen, setNewRoleOpen] = useState(false);
  const [pendingSwitchRole, setPendingSwitchRole] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const allRoles = useMemo<Array<AdminRoleSummary & { isDraft?: boolean }>>(() => {
    const serverRoles = rolesQuery.data ?? [];
    const serverSet = new Set(serverRoles.map((r) => r.role));
    const drafts = draftRoles
      .filter((r) => !serverSet.has(r))
      .map((r) => ({ role: r, isBuiltIn: false, userCount: 0, modelCount: 0, isDraft: true }));
    return [...serverRoles, ...drafts];
  }, [rolesQuery.data, draftRoles]);

  const baselineMatrix = useMemo<RoleMatrixMap>(() => {
    const map: RoleMatrixMap = {};
    for (const perm of permsQuery.data ?? []) {
      if (perm.role === selectedRole) {
        map[perm.modelId] = {
          canRead: perm.canRead,
          canCreate: perm.canCreate,
          canUpdate: perm.canUpdate,
          canDelete: perm.canDelete,
        };
      }
    }
    return map;
  }, [permsQuery.data, selectedRole]);

  useEffect(() => {
    setDraftMatrix(baselineMatrix);
    setSaveError(null);
  }, [baselineMatrix, selectedRole]);

  const dirtyCount = useMemo(
    () => (selectedRole === "admin" ? 0 : countMatrixChanges(baselineMatrix, draftMatrix)),
    [baselineMatrix, draftMatrix, selectedRole],
  );
  const isDirty = dirtyCount > 0;

  useEffect(() => {
    setFormDirty(isDirty);
    return () => setFormDirty(false);
  }, [isDirty, setFormDirty]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    return isDirty && currentLocation.pathname !== nextLocation.pathname;
  });

  const saveMutation = useMutation({
    mutationFn: (payload: { role: string; matrix: RoleMatrixMap }) => {
      const permissions = Object.entries(payload.matrix)
        .filter(
          ([, flags]) => flags.canRead || flags.canCreate || flags.canUpdate || flags.canDelete,
        )
        .map(([modelId, flags]) => ({
          modelId,
          canRead: flags.canRead,
          canCreate: flags.canCreate,
          canUpdate: flags.canUpdate,
          canDelete: flags.canDelete,
        }));
      return replaceRolePermissions(payload.role, { permissions });
    },
    onSuccess: async (_res, vars) => {
      setSaveError(null);
      setDraftRoles((prev) => prev.filter((r) => r !== vars.role));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.roles() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.permissions() }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
      toast.success(t("settings.roles.savedToast", { role: vars.role }));
    },
    onError: (err) => {
      setSaveError(getErrorMessage(t, err));
    },
  });

  const capabilityMutation = useMutation({
    mutationFn: (payload: { role: string; canUseDevMode: boolean }) =>
      updateRoleCapabilities(payload.role, payload.canUseDevMode),
    onSuccess: async (updated) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.roleCapabilities() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.auth.me() }),
      ]);
      toast.success(
        updated.canUseDevMode
          ? t("settings.roles.devModeEnabledToast", { role: updated.role })
          : t("settings.roles.devModeDisabledToast", { role: updated.role }),
      );
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const selectedRoleCanUseDevMode = useMemo(() => {
    if (selectedRole === "admin") return true;
    return capabilitiesQuery.data?.find((c) => c.role === selectedRole)?.canUseDevMode ?? false;
  }, [capabilitiesQuery.data, selectedRole]);

  const isLoading = rolesQuery.isLoading || overviewQuery.isLoading || permsQuery.isLoading;
  const loadError = rolesQuery.error ?? overviewQuery.error ?? permsQuery.error;

  if (isLoading) {
    return <PageLoading />;
  }

  if (loadError) {
    return (
      <ErrorState
        error={loadError}
        onRetry={() => {
          void rolesQuery.refetch();
          void overviewQuery.refetch();
          void permsQuery.refetch();
        }}
      />
    );
  }

  const handleSelectRole = (role: string): void => {
    if (role === selectedRole) return;
    if (isDirty) {
      setPendingSwitchRole(role);
      return;
    }
    setSelectedRole(role);
  };

  const handleToggle = (modelId: string, action: PermissionAction, checked: boolean): void => {
    if (selectedRole === "admin") return;
    setDraftMatrix((prev) => ({
      ...prev,
      [modelId]: toggleRolePermission(prev[modelId], action, checked),
    }));
  };

  const apps = overviewQuery.data?.apps ?? [];
  const hasModels = apps.some((a) => a.models.length > 0);
  const selectedRoleSummary = allRoles.find((r) => r.role === selectedRole);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("settings.roles.heading")}</h1>
          <p className="text-sm text-muted-foreground">{t("settings.roles.subtitle")}</p>
        </div>
        <Button type="button" onClick={() => setNewRoleOpen(true)} data-testid="new-role-btn">
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("settings.roles.newRole")}</span>
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-[260px_1fr]">
        {/* Role list */}
        <Card className="h-fit">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t("settings.roles.listHeading")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 p-2 pt-0">
            {allRoles.map((r) => {
              const active = r.role === selectedRole;
              return (
                <button
                  key={r.role}
                  type="button"
                  data-testid={`role-item-${r.role}`}
                  onClick={() => handleSelectRole(r.role)}
                  className={cn(
                    "flex w-full flex-col gap-1 rounded-md px-3 py-2 text-start text-sm transition-colors",
                    active ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{r.role}</span>
                    {r.isBuiltIn && (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs",
                          active
                            ? "bg-primary-foreground/20 text-primary-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        <span>{t("settings.roles.builtInBadge")}</span>
                      </span>
                    )}
                    {r.isDraft && (
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-xs",
                          active
                            ? "bg-primary-foreground/20 text-primary-foreground"
                            : "bg-amber-500/15 text-amber-700",
                        )}
                      >
                        {t("settings.roles.draftBadge")}
                      </span>
                    )}
                  </div>
                  <div
                    className={cn(
                      "flex flex-wrap gap-2 text-xs",
                      active ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    {!r.isBuiltIn && r.modelCount === 0 && r.userCount > 0 ? (
                      <span>
                        {t("settings.roles.zeroModelsAssignedHint", { count: r.userCount })}
                      </span>
                    ) : (
                      <>
                        <span>{t("settings.roles.userCount", { count: r.userCount })}</span>
                        {!r.isBuiltIn && (
                          <span>{t("settings.roles.modelCount", { count: r.modelCount })}</span>
                        )}
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* Matrix */}
        <div className="min-w-0 space-y-4">
          {selectedRole === "admin" ? (
            <Card className="border-primary/30 bg-primary/5" data-testid="admin-readonly-banner">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>{t("settings.roles.adminReadOnlyTitle")}</span>
                </CardTitle>
                <CardDescription>{t("settings.roles.adminReadOnlyDescription")}</CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("settings.roles.writesImplyReadNote")}
              {selectedRoleSummary &&
              !selectedRoleSummary.isBuiltIn &&
              selectedRoleSummary.modelCount === 0 &&
              selectedRoleSummary.userCount > 0
                ? ` (${t("settings.roles.zeroModelsAssignedHint", { count: selectedRoleSummary.userCount })})`
                : ""}
            </p>
          )}

          <Card>
            <CardContent className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="text-sm font-medium">{t("settings.roles.devModeLabel")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("settings.roles.devModeDescription")}
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  data-testid="role-dev-mode-toggle"
                  checked={selectedRoleCanUseDevMode}
                  disabled={selectedRole === "admin" || capabilityMutation.isPending}
                  onChange={(e) => {
                    capabilityMutation.mutate({
                      role: selectedRole,
                      canUseDevMode: e.target.checked,
                    });
                  }}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                <span>{t("settings.roles.devModeToggle")}</span>
              </label>
            </CardContent>
          </Card>

          {saveError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {saveError}
            </div>
          )}

          {!hasModels ? (
            <EmptyState
              title={t("settings.roles.emptyModelsTitle")}
              description={t("settings.roles.emptyModelsDescription")}
            />
          ) : (
            <Card>
              <CardContent className="p-0">
                <div
                  role="region"
                  aria-label={t("settings.roles.tableRegionLabel")}
                  tabIndex={0}
                  className="relative overflow-x-auto"
                >
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/40">
                        <th className="px-4 py-3 text-start font-medium">
                          {t("settings.roles.columns.model")}
                        </th>
                        <th className="px-3 py-3 text-center font-medium">
                          {t("settings.roles.columns.read")}
                        </th>
                        <th className="px-3 py-3 text-center font-medium">
                          {t("settings.roles.columns.create")}
                        </th>
                        <th className="px-3 py-3 text-center font-medium">
                          {t("settings.roles.columns.update")}
                        </th>
                        <th className="px-3 py-3 text-center font-medium">
                          {t("settings.roles.columns.delete")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {apps.map((app) => {
                        if (app.models.length === 0) return null;
                        return (
                          <FragmentAppGroup
                            key={app.id}
                            appLabel={app.label}
                            models={app.models}
                            isAdmin={selectedRole === "admin"}
                            matrix={draftMatrix}
                            onToggle={handleToggle}
                          />
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {isDirty && (
        <div
          data-testid="role-pending-bar"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card px-4 py-3 shadow-lg"
        >
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium">
              {t("settings.roles.pendingChanges", { count: dirtyCount })}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={() => {
                  setDraftMatrix(baselineMatrix);
                  setSaveError(null);
                }}
                data-testid="discard-role-matrix-btn"
              >
                {t("settings.roles.discard")}
              </Button>
              <Button
                type="button"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate({ role: selectedRole, matrix: draftMatrix })}
                data-testid="save-role-matrix-btn"
              >
                {saveMutation.isPending ? t("settings.roles.saving") : t("settings.roles.save")}
              </Button>
            </div>
          </div>
        </div>
      )}

      <NewRoleDialog
        open={newRoleOpen}
        onOpenChange={setNewRoleOpen}
        existingRoles={allRoles.map((r) => r.role)}
        onCreateDraft={(roleName) => {
          setDraftRoles((prev) => (prev.includes(roleName) ? prev : [...prev, roleName]));
          setSelectedRole(roleName);
        }}
      />

      {/* Leave / switch role confirmation */}
      <Dialog
        open={blocker.state === "blocked" || pendingSwitchRole !== null}
        onOpenChange={(open) => {
          if (!open) {
            if (blocker.state === "blocked") blocker.reset();
            setPendingSwitchRole(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.roles.leaveTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.roles.leaveBody", { role: selectedRole })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (blocker.state === "blocked") blocker.reset();
                setPendingSwitchRole(null);
              }}
              data-testid="role-leave-stay-btn"
            >
              {t("settings.roles.leaveStay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                const nextRole = pendingSwitchRole;
                setPendingSwitchRole(null);
                setDraftMatrix(baselineMatrix);
                setFormDirty(false);
                if (blocker.state === "blocked") {
                  blocker.proceed();
                } else if (nextRole) {
                  setSelectedRole(nextRole);
                }
              }}
              data-testid="role-leave-discard-btn"
            >
              {t("settings.roles.leaveDiscard")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface FragmentAppGroupProps {
  appLabel: string;
  models: ReadonlyArray<{ id: string; apiName: string; label: string }>;
  isAdmin: boolean;
  matrix: RoleMatrixMap;
  onToggle: (modelId: string, action: PermissionAction, checked: boolean) => void;
}

function FragmentAppGroup({
  appLabel,
  models,
  isAdmin,
  matrix,
  onToggle,
}: FragmentAppGroupProps): ReactElement {
  return (
    <>
      <tr className="border-b border-border bg-muted/20">
        <th
          colSpan={5}
          className="px-4 py-2 text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {appLabel}
        </th>
      </tr>
      {models.map((m) => {
        const flags = isAdmin
          ? { canRead: true, canCreate: true, canUpdate: true, canDelete: true }
          : (matrix[m.id] ?? EMPTY_PERMISSION_FLAGS);
        return (
          <tr key={m.id} className="border-b border-border last:border-b-0">
            <td className="px-4 py-2.5 text-start">
              <div className="font-medium">{m.label}</div>
              <div className="text-xs text-muted-foreground">{m.apiName}</div>
            </td>
            {(
              [
                ["read", flags.canRead],
                ["create", flags.canCreate],
                ["update", flags.canUpdate],
                ["delete", flags.canDelete],
              ] as const
            ).map(([action, checked]) => (
              <td key={action} className="px-3 py-2.5 text-center">
                <input
                  type="checkbox"
                  aria-label={`${m.label} ${action}`}
                  data-testid={`perm-${m.apiName}-${action}`}
                  checked={checked}
                  disabled={isAdmin}
                  onChange={(e) => onToggle(m.id, action, e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </td>
            ))}
          </tr>
        );
      })}
    </>
  );
}
