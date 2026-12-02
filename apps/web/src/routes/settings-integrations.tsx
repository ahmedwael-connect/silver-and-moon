import { KeyRound, Webhook, FileCode2 } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiKeysTab } from "@/features/settings/ApiKeysTab";
import { OpenApiDocsTab } from "@/features/settings/OpenApiDocsTab";
import { WebhooksTab } from "@/features/settings/WebhooksTab";
import { cn } from "@/lib/utils";

type IntegrationTab = "api-keys" | "webhooks" | "openapi";

export function SettingsIntegrationsPage(): ReactElement {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<IntegrationTab>("api-keys");

  const tabs: Array<{ id: IntegrationTab; label: string; icon: ReactElement }> = [
    {
      id: "api-keys",
      label: t("settings.integrations.tabs.apiKeys"),
      icon: <KeyRound className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: "webhooks",
      label: t("settings.integrations.tabs.webhooks"),
      icon: <Webhook className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: "openapi",
      label: t("settings.integrations.tabs.openapi"),
      icon: <FileCode2 className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {t("settings.integrations.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("settings.integrations.subtitle")}</p>
      </div>

      <div
        role="tablist"
        aria-label={t("settings.integrations.title")}
        className="flex gap-2 border-b border-border pb-2"
      >
        {tabs.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                isSelected
                  ? "bg-primary text-primary-foreground"
                  : "text-foreground hover:bg-accent",
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel">
        {activeTab === "api-keys" ? <ApiKeysTab /> : null}
        {activeTab === "webhooks" ? <WebhooksTab /> : null}
        {activeTab === "openapi" ? <OpenApiDocsTab /> : null}
      </div>
    </div>
  );
}
