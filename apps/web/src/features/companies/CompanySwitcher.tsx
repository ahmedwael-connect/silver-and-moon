import { Building2, Check, ChevronsUpDown } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCompany } from "./CompanyContext";

export function CompanySwitcher(): ReactElement {
  const { t } = useTranslation();
  const { company, memberships, switchCompany } = useCompany();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={`${t("company.switcherLabel")}: ${company.name}`}
          data-testid="company-switcher"
          className="gap-2"
        >
          <Building2 className="h-4 w-4" aria-hidden="true" />
          <span>{company.name}</span>
          <ChevronsUpDown className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {memberships.map((m) => (
          <DropdownMenuItem
            key={m.id}
            data-testid={`company-option-${m.code}`}
            onSelect={() => {
              void switchCompany(m.code);
            }}
          >
            <Check
              className={m.id === company.id ? "h-4 w-4 opacity-100" : "h-4 w-4 opacity-0"}
              aria-hidden="true"
            />
            <span>{m.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
