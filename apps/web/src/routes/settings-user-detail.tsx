import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, KeyRound } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/features/auth/AuthContext";
import { mapAdminError } from "@/features/settings/admin-errors";
import { EffectiveAccessSection } from "@/features/settings/EffectiveAccessSection";
import { formatAdminTimestamp } from "@/features/settings/format-timestamp";
import { ResetPasswordDialog } from "@/features/settings/ResetPasswordDialog";
import { RoleTagInput } from "@/features/settings/RoleTagInput";
import {
  evaluateSelfAction,
  getSelfActionRedirect,
  type SelfActionKind,
} from "@/features/settings/self-protection";
import { SelfActionConfirmDialog } from "@/features/settings/SelfActionConfirmDialog";
import {
  buildProfilePatch,
  isCompaniesSectionDirty,
  isProfileSectionDirty,
  isRolesSectionDirty,
  isStatusSectionDirty,
  mergeRoleSuggestions,
  normalizeRoleList,
  validateCompanyAssignment,
} from "@/features/settings/user-form";
import {
  fetchAdminCompanies,
  fetchAdminUser,
  fetchMetaPermissions,
  setAdminUserCompanies,
  updateAdminUser,
} from "@/lib/api/admin";
import { queryKeys } from "@/lib/query-keys";

export function SettingsUserDetailPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: currentUser, refreshUser } = useAuth();

  const userId = id ?? "";

  const userQuery = useQuery({
    queryKey: queryKeys.admin.user(userId),
    queryFn: ({ signal }) => fetchAdminUser(userId, signal),
    enabled: userId.length > 0,
  });

  const companiesQuery = useQuery({
    queryKey: queryKeys.admin.companies(),
    queryFn: ({ signal }) => fetchAdminCompanies(signal),
  });

  const permissionsQuery = useQuery({
    queryKey: queryKeys.meta.permissions(),
    queryFn: ({ signal }) => fetchMetaPermissions(signal),
  });

  const targetUser = userQuery.data;

  const [displayName, setDisplayName] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [roles, setRoles] = useState<string[]>([]);
  const [companyIds, setCompanyIds] = useState<string[]>([]);
  const [defaultCompanyId, setDefaultCompanyId] = useState<string | null>(null);

  const [profileError, setProfileError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [companiesError, setCompaniesError] = useState<string | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [pendingSelfAction, setPendingSelfAction] = useState<Exclude<
    SelfActionKind,
    "none"
  > | null>(null);

  useEffect(() => {
    if (!targetUser) return;
    setDisplayName(targetUser.displayName);
    setIsActive(targetUser.isActive);
    setRoles(targetUser.roles);
    setCompanyIds(targetUser.companies.map((c) => c.id));
    setDefaultCompanyId(targetUser.companies.find((c) => c.isDefault)?.id ?? null);
  }, [targetUser]);

  const roleSuggestions = useMemo(
    () =>
      mergeRoleSuggestions({
        permissionRoles: (permissionsQuery.data ?? []).map((p) => p.role),
        userRoles: targetUser?.roles ?? [],
      }),
    [permissionsQuery.data, targetUser?.roles],
  );

  function invalidateAdminCaches(): void {
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.user(userId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.usersAll() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.companies() });
  }

  const profileMutation = useMutation({
    mutationFn: (nextDisplayName: string) =>
      updateAdminUser(userId, buildProfilePatch({ displayName: nextDisplayName })),
    onSuccess: () => {
      setProfileError(null);
      toast.success(t("settings.users.detail.profileSavedToast"));
      invalidateAdminCaches();
    },
    onError: (err) => {
      const mapped = mapAdminError(err, t);
      setProfileError(mapped.fieldErrors["displayName"] ?? mapped.banner);
    },
  });

  const statusMutation = useMutation({
    mutationFn: (nextActive: boolean) => updateAdminUser(userId, { isActive: nextActive }),
    onSuccess: async (_data, nextActive) => {
      setStatusError(null);
      setPendingSelfAction(null);
      toast.success(t("settings.users.detail.statusSavedToast"));
      invalidateAdminCaches();
      if (currentUser && targetUser && currentUser.id === targetUser.id && !nextActive) {
        await refreshUser();
        navigate("/login", { replace: true });
      }
    },
    onError: (err) => {
      setPendingSelfAction(null);
      const mapped = mapAdminError(err, t);
      setStatusError(mapped.banner ?? mapped.fieldErrors["isActive"] ?? null);
    },
  });

  const rolesMutation = useMutation({
    mutationFn: (nextRoles: string[]) =>
      updateAdminUser(userId, { roles: normalizeRoleList(nextRoles) }),
    onSuccess: async (_data, nextRoles) => {
      setRolesError(null);
      setPendingSelfAction(null);
      toast.success(t("settings.users.detail.rolesSavedToast"));
      invalidateAdminCaches();
      if (
        currentUser &&
        targetUser &&
        currentUser.id === targetUser.id &&
        currentUser.roles.includes("admin") &&
        !normalizeRoleList(nextRoles).includes("admin")
      ) {
        await refreshUser();
        navigate("/403", { replace: true });
      }
    },
    onError: (err) => {
      setPendingSelfAction(null);
      const mapped = mapAdminError(err, t);
      setRolesError(mapped.banner ?? mapped.fieldErrors["roles"] ?? null);
    },
  });

  const companiesMutation = useMutation({
    mutationFn: (input: { companyIds: string[]; defaultCompanyId: string }) =>
      setAdminUserCompanies(userId, input),
    onSuccess: () => {
      setCompaniesError(null);
      toast.success(t("settings.users.detail.companiesSavedToast"));
      invalidateAdminCaches();
    },
    onError: (err) => {
      const mapped = mapAdminError(err, t);
      setCompaniesError(
        mapped.banner ??
          mapped.fieldErrors["companyIds"] ??
          mapped.fieldErrors["defaultCompanyId"] ??
          null,
      );
    },
  });

  if (userQuery.isPending) {
    return <PageLoading />;
  }

  if (userQuery.isError || !targetUser) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link to="/settings/users">
            <ArrowLeft className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{t("settings.users.detail.backToUsers")}</span>
          </Link>
        </Button>
        <ErrorState error={userQuery.error} onRetry={() => void userQuery.refetch()} />
      </div>
    );
  }

  const createdTs = formatAdminTimestamp(targetUser.createdAt, Date.now(), i18n.language);
  const lastLoginTs = formatAdminTimestamp(targetUser.lastLoginAt, Date.now(), i18n.language);
  const profileDirty = isProfileSectionDirty(targetUser, { displayName });
  const statusDirty = isStatusSectionDirty(targetUser, isActive);
  const rolesDirty = isRolesSectionDirty(targetUser, roles);
  const companiesDirty = isCompaniesSectionDirty(targetUser, companyIds, defaultCompanyId);
  const allCompanies = companiesQuery.data ?? [];

  function handleSaveProfile(event: FormEvent): void {
    event.preventDefault();
    const trimmed = displayName.trim();
    if (trimmed.length === 0 || trimmed.length > 120) {
      setProfileError(t("settings.users.errors.displayNameRequired"));
      return;
    }
    setProfileError(null);
    profileMutation.mutate(trimmed);
  }

  function handleSaveStatus(event: FormEvent): void {
    event.preventDefault();
    setStatusError(null);
    const selfAction = evaluateSelfAction({
      currentUserId: currentUser?.id ?? "",
      targetUserId: targetUser?.id ?? "",
      currentRoles: currentUser?.roles ?? [],
      currentIsActive: targetUser?.isActive ?? true,
      nextIsActive: isActive,
    });
    if (selfAction === "self_deactivate") {
      setPendingSelfAction("self_deactivate");
      return;
    }
    statusMutation.mutate(isActive);
  }

  function handleSaveRoles(event: FormEvent): void {
    event.preventDefault();
    setRolesError(null);
    const normalized = normalizeRoleList(roles);
    const selfAction = evaluateSelfAction({
      currentUserId: currentUser?.id ?? "",
      targetUserId: targetUser?.id ?? "",
      currentRoles: currentUser?.roles ?? [],
      nextRoles: normalized,
      currentIsActive: targetUser?.isActive ?? true,
    });
    if (selfAction === "self_remove_admin") {
      setPendingSelfAction("self_remove_admin");
      return;
    }
    rolesMutation.mutate(normalized);
  }

  function handleConfirmSelfAction(): void {
    if (pendingSelfAction === "self_deactivate") {
      statusMutation.mutate(false);
    } else if (pendingSelfAction === "self_remove_admin") {
      rolesMutation.mutate(normalizeRoleList(roles));
    }
  }

  function toggleCompany(companyId: string): void {
    setCompanyIds((prev) => {
      const exists = prev.includes(companyId);
      const next = exists ? prev.filter((c) => c !== companyId) : [...prev, companyId];
      if (exists && defaultCompanyId === companyId) {
        setDefaultCompanyId(next[0] ?? null);
      } else if (!exists && !defaultCompanyId) {
        setDefaultCompanyId(companyId);
      }
      return next;
    });
  }

  function handleSaveCompanies(event: FormEvent): void {
    event.preventDefault();
    const check = validateCompanyAssignment(companyIds, defaultCompanyId);
    if (!check.ok) {
      setCompaniesError(t(check.errorKey));
      return;
    }
    if (!defaultCompanyId) return;
    setCompaniesError(null);
    companiesMutation.mutate({ companyIds, defaultCompanyId });
  }

  const selfActionRedirect = pendingSelfAction ? getSelfActionRedirect(pendingSelfAction) : null;
  void selfActionRedirect;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ms-2">
          <Link to="/settings/users">
            <ArrowLeft className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{t("settings.users.detail.backToUsers")}</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{targetUser.displayName}</h1>
            <p className="text-sm text-muted-foreground">{targetUser.email}</p>
          </div>
          <Badge variant={targetUser.isActive ? "default" : "outline"}>
            {targetUser.isActive
              ? t("settings.users.statusActive")
              : t("settings.users.statusInactive")}
          </Badge>
        </div>

        <dl className="flex flex-wrap gap-6 pt-1 text-xs text-muted-foreground">
          <div>
            <dt className="font-medium text-foreground">{t("settings.users.detail.createdAt")}</dt>
            <dd title={createdTs?.exact}>{createdTs?.exact ?? targetUser.createdAt}</dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">
              {t("settings.users.detail.lastLoginAt")}
            </dt>
            <dd title={lastLoginTs?.exact}>
              {lastLoginTs ? lastLoginTs.exact : t("settings.users.neverLoggedIn")}
            </dd>
          </div>
        </dl>
      </div>

      {/* 1. Profile */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("settings.users.detail.profileTitle")}</CardTitle>
          <CardDescription>{t("settings.users.detail.profileDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-4" noValidate>
            {profileError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {profileError}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="detail-user-email">{t("settings.users.create.emailLabel")}</Label>
              <Input id="detail-user-email" type="email" value={targetUser.email} disabled />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="detail-user-display-name">
                {t("settings.users.create.displayNameLabel")}
              </Label>
              <Input
                id="detail-user-display-name"
                type="text"
                value={displayName}
                disabled={profileMutation.isPending}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={!profileDirty || profileMutation.isPending}
                data-testid="save-profile-btn"
              >
                {profileMutation.isPending
                  ? t("settings.users.detail.saving")
                  : t("settings.users.detail.saveProfile")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 2. Status */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("settings.users.detail.statusTitle")}</CardTitle>
          <CardDescription>{t("settings.users.detail.statusDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveStatus} className="space-y-4">
            {statusError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {statusError}
              </div>
            )}
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isActive}
                disabled={statusMutation.isPending}
                onChange={(e) => setIsActive(e.target.checked)}
                data-testid="user-active-checkbox"
                className="h-4 w-4 rounded border-input"
              />
              <span>{t("settings.users.detail.activeToggleLabel")}</span>
            </label>
            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={!statusDirty || statusMutation.isPending}
                data-testid="save-status-btn"
              >
                {statusMutation.isPending
                  ? t("settings.users.detail.saving")
                  : t("settings.users.detail.saveStatus")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 3. Roles */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("settings.users.detail.rolesTitle")}</CardTitle>
          <CardDescription>{t("settings.users.detail.rolesDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveRoles} className="space-y-4">
            {rolesError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {rolesError}
              </div>
            )}
            <RoleTagInput
              id="detail-user-roles"
              label={t("settings.users.create.rolesLabel")}
              roles={roles}
              suggestions={roleSuggestions}
              disabled={rolesMutation.isPending}
              onChange={setRoles}
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={!rolesDirty || rolesMutation.isPending}
                data-testid="save-roles-btn"
              >
                {rolesMutation.isPending
                  ? t("settings.users.detail.saving")
                  : t("settings.users.detail.saveRoles")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 4. Company access */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("settings.users.detail.companiesTitle")}</CardTitle>
          <CardDescription>{t("settings.users.detail.companiesDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveCompanies} className="space-y-4">
            {companiesError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {companiesError}
              </div>
            )}
            <div className="space-y-2">
              {allCompanies.map((company) => {
                const checked = companyIds.includes(company.id);
                const isDefault = defaultCompanyId === company.id;
                return (
                  <div
                    key={company.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                  >
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={companiesMutation.isPending || (!company.isActive && !checked)}
                        onChange={() => toggleCompany(company.id)}
                        className="h-4 w-4 rounded border-input"
                      />
                      <span className="font-medium">{company.name}</span>
                      <span className="text-xs text-muted-foreground">{company.code}</span>
                      {!company.isActive && (
                        <Badge variant="outline">{t("settings.companies.statusInactive")}</Badge>
                      )}
                    </label>
                    {checked && (
                      <div className="flex items-center gap-2">
                        {isDefault ? (
                          <Badge variant="default">{t("settings.users.detail.defaultBadge")}</Badge>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={companiesMutation.isPending}
                            onClick={() => setDefaultCompanyId(company.id)}
                          >
                            {t("settings.users.detail.setDefault")}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={!companiesDirty || companiesMutation.isPending}
                data-testid="save-companies-btn"
              >
                {companiesMutation.isPending
                  ? t("settings.users.detail.saving")
                  : t("settings.users.detail.saveCompanies")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 5. Effective access */}
      <EffectiveAccessSection userRoles={targetUser.roles} />

      {/* 6. Password */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("settings.users.detail.passwordTitle")}</CardTitle>
          <CardDescription>{t("settings.users.detail.passwordDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            type="button"
            variant="outline"
            onClick={() => setResetOpen(true)}
            data-testid="open-reset-password-btn"
          >
            <KeyRound className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{t("settings.users.detail.resetPasswordButton")}</span>
          </Button>
        </CardContent>
      </Card>

      <ResetPasswordDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        userId={targetUser.id}
        userEmail={targetUser.email}
        userDisplayName={targetUser.displayName}
      />

      <SelfActionConfirmDialog
        kind={pendingSelfAction}
        pending={statusMutation.isPending || rolesMutation.isPending}
        onCancel={() => setPendingSelfAction(null)}
        onConfirm={handleConfirmSelfAction}
      />
    </div>
  );
}
