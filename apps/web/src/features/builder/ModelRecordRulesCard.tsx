import { FilterNodeSchema, type RecordRuleDto, RECORD_RULE_PLACEHOLDERS } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shield, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createModelRecordRule,
  deleteRecordRule,
  listModelRecordRules,
  updateRecordRule,
} from "@/lib/api/record-rules";

export interface ModelRecordRulesCardProps {
  modelId: string;
  locked?: boolean;
}

const DEFAULT_DOMAIN_JSON = JSON.stringify(
  { field: "createdBy", op: "eq", value: "$user.id" },
  null,
  2,
);

export function ModelRecordRulesCard({
  modelId,
  locked = false,
}: ModelRecordRulesCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [domainJson, setDomainJson] = useState(DEFAULT_DOMAIN_JSON);
  const [permRead, setPermRead] = useState(true);
  const [permUpdate, setPermUpdate] = useState(false);
  const [permDelete, setPermDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const queryKey = ["meta", "models", modelId, "record-rules"] as const;

  const rulesQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) => listModelRecordRules(modelId, signal),
  });

  const createMutation = useMutation({
    mutationFn: (payload: Parameters<typeof createModelRecordRule>[1]) =>
      createModelRecordRule(modelId, payload),
    onSuccess: () => {
      toast.success(t("builder.recordRules.createdToast"));
      setName("");
      setRole("");
      setDomainJson(DEFAULT_DOMAIN_JSON);
      setPermRead(true);
      setPermUpdate(false);
      setPermDelete(false);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : t("builder.recordRules.saveError"));
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      updateRecordRule(id, { active }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteRecordRule(id),
    onSuccess: () => {
      toast.success(t("builder.recordRules.deletedToast"));
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError(t("builder.recordRules.errors.nameRequired"));
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(domainJson);
    } catch {
      setFormError(t("builder.recordRules.errors.invalidJson"));
      return;
    }

    const parsedDomain = FilterNodeSchema.safeParse(parsedJson);
    if (!parsedDomain.success) {
      setFormError(t("builder.recordRules.errors.invalidDomain"));
      return;
    }

    createMutation.mutate({
      name: trimmedName,
      role: role.trim() ? role.trim() : null,
      domain: parsedDomain.data,
      permRead,
      permUpdate,
      permDelete,
      active: true,
    });
  };

  const rules: RecordRuleDto[] = rulesQuery.data?.data ?? [];

  return (
    <Card data-testid="model-record-rules-card">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-primary" />
          <CardTitle>{t("builder.recordRules.title")}</CardTitle>
        </div>
        <CardDescription>
          {t("builder.recordRules.description", {
            placeholders: RECORD_RULE_PLACEHOLDERS.join(", "),
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {rules.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.recordRules.empty")}</p>
        ) : (
          <div className="space-y-2">
            {rules.map((rule) => (
              <div
                key={rule.id}
                data-testid={`record-rule-row-${rule.name}`}
                className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border p-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-sm">{rule.name}</span>
                    <Badge variant="outline">
                      {rule.role ? rule.role : t("builder.recordRules.globalBadge")}
                    </Badge>
                    {!rule.active && (
                      <Badge variant="secondary">{t("builder.recordRules.inactiveBadge")}</Badge>
                    )}
                    {rule.permRead && (
                      <Badge variant="secondary">{t("builder.recordRules.permReadShort")}</Badge>
                    )}
                    {rule.permUpdate && (
                      <Badge variant="secondary">{t("builder.recordRules.permUpdateShort")}</Badge>
                    )}
                    {rule.permDelete && (
                      <Badge variant="secondary">{t("builder.recordRules.permDeleteShort")}</Badge>
                    )}
                  </div>
                  <pre
                    className="overflow-x-auto rounded bg-muted/50 px-2 py-1 text-xs font-mono text-start"
                    dir="ltr"
                  >
                    {JSON.stringify(rule.domain)}
                  </pre>
                </div>
                {!locked && !rule.packageManaged && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        toggleActiveMutation.mutate({ id: rule.id, active: !rule.active })
                      }
                    >
                      {rule.active
                        ? t("builder.recordRules.disable")
                        : t("builder.recordRules.enable")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("builder.recordRules.deleteAria", { name: rule.name })}
                      onClick={() => deleteMutation.mutate(rule.id)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {!locked && (
          <form onSubmit={handleSubmit} className="space-y-4 rounded-md border border-border p-4">
            <div className="text-sm font-medium">{t("builder.recordRules.addTitle")}</div>

            {formError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="record-rule-name">{t("builder.recordRules.nameLabel")}</Label>
                <Input
                  id="record-rule-name"
                  data-testid="record-rule-name-input"
                  value={name}
                  placeholder={t("builder.recordRules.namePlaceholder")}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="record-rule-role">{t("builder.recordRules.roleLabel")}</Label>
                <Input
                  id="record-rule-role"
                  data-testid="record-rule-role-input"
                  value={role}
                  placeholder={t("builder.recordRules.rolePlaceholder")}
                  onChange={(e) => setRole(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="record-rule-domain">{t("builder.recordRules.domainLabel")}</Label>
              <textarea
                id="record-rule-domain"
                data-testid="record-rule-domain-input"
                dir="ltr"
                rows={4}
                className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                value={domainJson}
                onChange={(e) => setDomainJson(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={permRead}
                  onChange={(e) => setPermRead(e.target.checked)}
                />
                <span>{t("builder.recordRules.permRead")}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={permUpdate}
                  onChange={(e) => setPermUpdate(e.target.checked)}
                />
                <span>{t("builder.recordRules.permUpdate")}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={permDelete}
                  onChange={(e) => setPermDelete(e.target.checked)}
                />
                <span>{t("builder.recordRules.permDelete")}</span>
              </label>
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                data-testid="record-rule-submit"
                disabled={createMutation.isPending}
              >
                {t("builder.recordRules.addButton")}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
