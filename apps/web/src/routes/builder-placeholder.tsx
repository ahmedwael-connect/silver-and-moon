import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function BuilderPlaceholderPage(): ReactElement {
  const { t } = useTranslation();

  return (
    <main className="mx-auto max-w-2xl p-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("shell.builderPlaceholderTitle")}</CardTitle>
          <CardDescription>{t("shell.builderPlaceholderDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link to="/">{t("common.goHome")}</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
