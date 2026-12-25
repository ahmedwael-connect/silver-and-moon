import { BRAND_NAME } from "@erp/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { type ReactElement, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/features/auth/AuthContext";
import { fetchPublicDatabases } from "@/lib/api/db-manager";
import { getErrorMessage } from "@/lib/errors";

const LoginFormSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
});
type LoginFormValues = z.infer<typeof LoginFormSchema>;

export function LoginPage(): ReactElement {
  const { t } = useTranslation();
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);
  const [databases, setDatabases] = useState<string[]>([]);
  const [selectedDb, setSelectedDb] = useState<string>("");
  const [dbManagerEnabled, setDbManagerEnabled] = useState(false);

  const requestedDb = searchParams.get("db");
  const returnTo = searchParams.get("returnTo");
  const safeReturnTo =
    returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";

  useEffect(() => {
    document.title = BRAND_NAME;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void fetchPublicDatabases(controller.signal)
      .then((res) => {
        if (!active) {
          return;
        }
        setDatabases(res.databases);
        setDbManagerEnabled(res.enabled);
        if (requestedDb && res.databases.includes(requestedDb)) {
          setSelectedDb(requestedDb);
        } else {
          setSelectedDb(res.defaultDatabase ?? res.databases[0] ?? "");
        }
      })
      .catch(() => {
        // Fallback silently to single-DB mode if /db/list is unavailable.
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [requestedDb]);

  useEffect(() => {
    if (user && !requestedDb) {
      navigate(safeReturnTo, { replace: true });
    }
  }, [user, requestedDb, navigate, safeReturnTo]);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(LoginFormSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: LoginFormValues): Promise<void> => {
    setServerError(null);
    try {
      const targetDb = databases.length > 1 && selectedDb ? selectedDb : (requestedDb ?? undefined);
      await login(values.email, values.password, targetDb);
      navigate(safeReturnTo, { replace: true });
    } catch (err) {
      setServerError(getErrorMessage(t, err));
    } finally {
      // Always clear password after any attempt.
      setValue("password", "");
    }
  };

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center gap-5 bg-muted/30 p-4">
      <div className="absolute end-4 top-4 flex items-center gap-1">
        <ThemeSwitcher />
        <LanguageSwitcher />
      </div>
      <div className="flex flex-col items-center">
        <img
          src="/brand/silver-moon-logo.png"
          alt={t("brand.name")}
          data-testid="login-brand-logo"
          className="h-24 w-auto object-contain drop-shadow-[0_1px_2px_rgba(15,23,42,0.28)] dark:drop-shadow-[0_2px_10px_rgba(255,255,255,0.12)] sm:h-28"
        />
        <span dir="ltr" className="sr-only">
          {t("brand.name")}
        </span>
      </div>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-semibold leading-none tracking-tight">
            {t("auth.loginTitle")}
          </h1>
          <CardDescription>{t("auth.loginSubtitle")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {databases.length > 1 && (
              <div className="space-y-2">
                <Label htmlFor="login-db">{t("auth.database")}</Label>
                <select
                  id="login-db"
                  data-testid="login-db-select"
                  value={selectedDb}
                  onChange={(e) => setSelectedDb(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {databases.map((dbName) => (
                    <option key={dbName} value={dbName}>
                      {dbName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="login-email">{t("auth.email")}</Label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                {...register("email")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="login-password">{t("auth.password")}</Label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                {...register("password")}
              />
            </div>
            <div aria-live="polite" role="status">
              {serverError && (
                <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {serverError}
                </p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? t("auth.signingIn") : t("auth.signIn")}
            </Button>
          </form>
          {dbManagerEnabled && (
            <div className="mt-4 text-center">
              <Link
                to="/db/manager"
                data-testid="login-manage-databases-link"
                className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("auth.manageDatabases")}
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
