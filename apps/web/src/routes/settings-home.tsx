import { Building2, Coins, History, Shield, ShieldAlert, Users } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function SettingsHomePage(): ReactElement {
  const { t } = useTranslation();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("settings.home.heading")}</h1>
        <p className="text-sm text-muted-foreground">{t("settings.home.subtitle")}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <span>{t("settings.home.usersTitle")}</span>
            </CardTitle>
            <CardDescription>{t("settings.home.usersDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link to="/settings/users">{t("settings.home.usersAction")}</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Building2 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <span>{t("settings.home.companiesTitle")}</span>
            </CardTitle>
            <CardDescription>{t("settings.home.companiesDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link to="/settings/companies">{t("settings.home.companiesAction")}</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Coins className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <span>{t("settings.home.currenciesTitle")}</span>
            </CardTitle>
            <CardDescription>{t("settings.home.currenciesDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link to="/settings/currencies">{t("settings.home.currenciesAction")}</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Shield className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <span>{t("settings.home.rolesTitle")}</span>
            </CardTitle>
            <CardDescription>{t("settings.home.rolesDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link to="/settings/roles">{t("settings.home.rolesAction")}</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <History className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <span>{t("settings.home.changeLogTitle")}</span>
            </CardTitle>
            <CardDescription>{t("settings.home.changeLogDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link to="/settings/change-log">{t("settings.home.changeLogAction")}</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldAlert className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <span>{t("settings.home.securityLogTitle")}</span>
            </CardTitle>
            <CardDescription>{t("settings.home.securityLogDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link to="/settings/security-log">{t("settings.home.securityLogAction")}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
