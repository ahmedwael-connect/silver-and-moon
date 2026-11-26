import { X } from "lucide-react";
import { type KeyboardEvent, type ReactElement, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizeRoleList, validateRoleName } from "./user-form";

export interface RoleTagInputProps {
  id?: string;
  label: string;
  roles: string[];
  suggestions: string[];
  onChange: (nextRoles: string[]) => void;
  disabled?: boolean;
  error?: string;
}

export function RoleTagInput({
  id,
  label,
  roles,
  suggestions,
  onChange,
  disabled = false,
  error,
}: RoleTagInputProps): ReactElement {
  const { t } = useTranslation();
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [draft, setDraft] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  const availableSuggestions = suggestions.filter((s) => !roles.includes(s));

  function addRole(raw: string): void {
    const result = validateRoleName(raw);
    if (!result.ok) {
      setInputError(t(result.errorKey));
      return;
    }
    setInputError(null);
    setDraft("");
    onChange(normalizeRoleList([...roles, result.value]));
  }

  function removeRole(role: string): void {
    onChange(roles.filter((r) => r !== role));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      if (draft.trim().length > 0) {
        addRole(draft);
      }
    }
  }

  const displayedError = inputError ?? error ?? null;

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>{label}</Label>

      {roles.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="selected-roles">
          {roles.map((role) => (
            <Badge key={role} variant="secondary" className="gap-1 pe-1">
              <span>{role}</span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => removeRole(role)}
                aria-label={t("settings.users.create.removeRole", { role })}
                className="rounded-full p-0.5 hover:bg-muted-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <Input
          id={inputId}
          type="text"
          value={draft}
          disabled={disabled}
          placeholder={t("settings.users.create.rolesPlaceholder")}
          onChange={(e) => {
            setDraft(e.target.value);
            if (inputError) setInputError(null);
          }}
          onKeyDown={handleKeyDown}
          aria-invalid={displayedError ? true : undefined}
        />
        <Button
          type="button"
          variant="outline"
          disabled={disabled || draft.trim().length === 0}
          onClick={() => addRole(draft)}
        >
          {t("settings.users.create.rolesAdd")}
        </Button>
      </div>

      {availableSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            {t("settings.users.create.rolesSuggestions")}
          </span>
          {availableSuggestions.map((role) => (
            <Button
              key={role}
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              className="h-6 px-2 text-xs"
              onClick={() => addRole(role)}
            >
              {role}
            </Button>
          ))}
        </div>
      )}

      {displayedError && (
        <p role="alert" className="text-xs text-destructive">
          {displayedError}
        </p>
      )}
    </div>
  );
}
