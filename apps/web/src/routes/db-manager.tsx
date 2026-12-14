import { BRAND_NAME, type DatabaseSummaryDto } from "@erp/shared";
import { Building2, Database, Lock, Plus, Trash2, Users } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { Badge } from "@/components/ui/badge";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createManagedDatabase,
  deleteManagedDatabase,
  listManagedDatabases,
} from "@/lib/api/db-manager";
import { getErrorMessage } from "@/lib/errors";

export function DbManagerPage(): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();

  // Master password is kept strictly in React memory (never localStorage/sessionStorage).
  const [masterPassword, setMasterPassword] = useState<string>("");
  const [passwordInput, setPasswordInput] = useState<string>("");
  const [databases, setDatabases] = useState<DatabaseSummaryDto[] | null>(null);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState<boolean>(false);

  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [dbName, setDbName] = useState<string>("");
  const [companyName, setCompanyName] = useState<string>("");
  const [companyCode, setCompanyCode] = useState<string>("");
  const [adminEmail, setAdminEmail] = useState<string>("");
  const [adminDisplayName, setAdminDisplayName] = useState<string>("");
  const [adminPassword, setAdminPassword] = useState<string>("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);

  const [deleteTarget, setDeleteTarget] = useState<DatabaseSummaryDto | null>(null);
  const [confirmDbName, setConfirmDbName] = useState<string>("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  useEffect(() => {
    document.title = `${t("dbManager.title")} — ${BRAND_NAME}`;
  }, [t]);

  const handleUnlock = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setUnlockError(null);
    setIsUnlocking(true);
    try {
      const list = await listManagedDatabases(passwordInput);
      setMasterPassword(passwordInput);
      setDatabases(list);
      setPasswordInput("");
    } catch (err) {
      setUnlockError(getErrorMessage(t, err));
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleLock = (): void => {
    setMasterPassword("");
    setPasswordInput("");
    setDatabases(null);
    setUnlockError(null);
  };

  const handleCreateSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setCreateError(null);
    setIsCreating(true);
    try {
      await createManagedDatabase({
        masterPassword,
        dbName: dbName.trim(),
        adminEmail: adminEmail.trim(),
        adminPassword,
        ...(adminDisplayName.trim() ? { adminDisplayName: adminDisplayName.trim() } : {}),
        ...(companyName.trim() ? { companyName: companyName.trim() } : {}),
        ...(companyCode.trim() ? { companyCode: companyCode.trim() } : {}),
      });
      const updated = await listManagedDatabases(masterPassword);
      setDatabases(updated);
      setCreateOpen(false);
      setDbName("");
      setCompanyName("");
      setCompanyCode("");
      setAdminEmail("");
      setAdminDisplayName("");
      setAdminPassword("");
    } catch (err) {
      setCreateError(getErrorMessage(t, err));
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!deleteTarget) {
      return;
    }
    setDeleteError(null);
    setIsDeleting(true);
    try {
      await deleteManagedDatabase({
        masterPassword,
        dbName: deleteTarget.name,
        confirmDbName: confirmDbName.trim(),
      });
      const updated = await listManagedDatabases(masterPassword);
      setDatabases(updated);
      setDeleteTarget(null);
      setConfirmDbName("");
    } catch (err) {
      setDeleteError(getErrorMessage(t, err));
    } finally {
      setIsDeleting(false);
    }
  };

  if (databases === null) {
    return (
      <main className="relative flex min-h-screen items-center justify-center bg-muted/30 p-4">
        <div className="absolute end-4 top-4 flex items-center gap-1">
          <ThemeSwitcher />
          <LanguageSwitcher />
        </div>
        <Card className="w-full max-w-sm">
          <CardHeader>
            <p
              dir="ltr"
              className="w-fit text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {t("brand.name")}
            </p>
            <CardTitle className="flex items-center gap-2">
              <Database className="h-5 w-5" aria-hidden="true" />
              <span>{t("dbManager.title")}</span>
            </CardTitle>
            <CardDescription>{t("dbManager.unlockSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUnlock} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="db-master-password">{t("dbManager.masterPassword")}</Label>
                <Input
                  id="db-master-password"
                  data-testid="db-manager-master-password"
                  type="password"
                  autoComplete="off"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                />
              </div>
              <div aria-live="polite" role="status">
                {unlockError && (
                  <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {unlockError}
                  </p>
                )}
              </div>
              <Button
                type="submit"
                className="w-full"
                disabled={isUnlocking}
                data-testid="db-manager-unlock-btn"
              >
                {isUnlocking ? t("dbManager.unlocking") : t("dbManager.unlock")}
              </Button>
            </form>
            <div className="mt-4 text-center">
              <Link
                to="/login"
                className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("dbManager.backToLogin")}
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-muted/30 p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
              <Database className="h-6 w-6" aria-hidden="true" />
              <span>{t("dbManager.title")}</span>
            </h1>
            <p className="text-sm text-muted-foreground">{t("dbManager.subtitle")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeSwitcher />
            <LanguageSwitcher />
            <Button variant="outline" size="sm" asChild>
              <Link to="/login">{t("dbManager.backToLogin")}</Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleLock}
              data-testid="db-manager-lock-btn"
            >
              <Lock className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("dbManager.lock")}</span>
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
              data-testid="db-manager-create-btn"
            >
              <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("dbManager.createDatabase")}</span>
            </Button>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2" aria-label={t("dbManager.databasesLabel")}>
          {databases.map((db) => (
            <Card key={db.name} data-testid={`db-card-${db.name}`}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-lg font-medium" dir="ltr">
                    {db.name}
                  </CardTitle>
                  {db.isDefault && <Badge variant="secondary">{t("dbManager.defaultBadge")}</Badge>}
                </div>
                {db.platformVersion && (
                  <CardDescription>
                    {t("dbManager.platformVersion", { version: db.platformVersion })}
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-4 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                    <span>{t("dbManager.companyCount", { count: db.companyCount })}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Users className="h-4 w-4" aria-hidden="true" />
                    <span>{t("dbManager.userCount", { count: db.userCount })}</span>
                  </span>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate(`/login?db=${encodeURIComponent(db.name)}`)}
                    data-testid={`db-signin-${db.name}`}
                  >
                    {t("dbManager.signIn")}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={db.isDefault}
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmDbName("");
                      setDeleteTarget(db);
                    }}
                    data-testid={`db-delete-${db.name}`}
                  >
                    <Trash2 className="me-1.5 h-4 w-4" aria-hidden="true" />
                    <span>{t("dbManager.delete")}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </section>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dbManager.createDialogTitle")}</DialogTitle>
            <DialogDescription>{t("dbManager.createDialogDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="create-db-name">{t("dbManager.dbNameLabel")}</Label>
              <Input
                id="create-db-name"
                data-testid="create-db-name"
                dir="ltr"
                required
                value={dbName}
                onChange={(e) => setDbName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="create-company-name">{t("dbManager.companyNameLabel")}</Label>
                <Input
                  id="create-company-name"
                  data-testid="create-company-name"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-company-code">{t("dbManager.companyCodeLabel")}</Label>
                <Input
                  id="create-company-code"
                  data-testid="create-company-code"
                  dir="ltr"
                  value={companyCode}
                  onChange={(e) => setCompanyCode(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="create-admin-email">{t("dbManager.adminEmailLabel")}</Label>
                <Input
                  id="create-admin-email"
                  data-testid="create-admin-email"
                  type="email"
                  dir="ltr"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-admin-display-name">
                  {t("dbManager.adminDisplayNameLabel")}
                </Label>
                <Input
                  id="create-admin-display-name"
                  data-testid="create-admin-display-name"
                  value={adminDisplayName}
                  onChange={(e) => setAdminDisplayName(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="create-admin-password">{t("dbManager.adminPasswordLabel")}</Label>
              <Input
                id="create-admin-password"
                data-testid="create-admin-password"
                type="password"
                required
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
              />
            </div>
            <div aria-live="polite" role="status">
              {createError && (
                <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {createError}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={isCreating}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={isCreating} data-testid="create-db-submit-btn">
                {isCreating ? t("dbManager.creating") : t("dbManager.createSubmit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setConfirmDbName("");
            setDeleteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dbManager.deleteDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("dbManager.deleteDialogDescription", { name: deleteTarget?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleDeleteSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="delete-confirm-db-name">{t("dbManager.confirmDbNameLabel")}</Label>
              <Input
                id="delete-confirm-db-name"
                data-testid="delete-confirm-db-name"
                dir="ltr"
                required
                value={confirmDbName}
                onChange={(e) => setConfirmDbName(e.target.value)}
              />
            </div>
            <div aria-live="polite" role="status">
              {deleteError && (
                <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {deleteError}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={isDeleting || confirmDbName.trim() !== (deleteTarget?.name ?? "")}
                data-testid="delete-db-submit-btn"
              >
                {isDeleting ? t("dbManager.deleting") : t("dbManager.deleteSubmit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
