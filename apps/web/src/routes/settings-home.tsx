import { Building2, Users } from "lucide-react";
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
      </div>
    </div>
  );
}
