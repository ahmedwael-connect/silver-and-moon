import type { UserCompanyMembershipDto } from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { clearCatalogEtagCache } from "@/lib/api/catalog";

export interface CompanyContextValue {
  company: UserCompanyMembershipDto;
  memberships: UserCompanyMembershipDto[];
  switchCompany: (targetCode: string) => Promise<void>;
}

const CompanyContext = createContext<CompanyContextValue | null>(null);

export interface CompanyProviderProps {
  company: UserCompanyMembershipDto;
  memberships: UserCompanyMembershipDto[];
  children: ReactNode;
}

export function CompanyProvider({
  company,
  memberships,
  children,
}: CompanyProviderProps): ReactElement {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { confirmLeave } = useUnsavedChanges();

  const switchCompany = useCallback(
    async (targetCode: string): Promise<void> => {
      if (targetCode === company.code) {
        return;
      }
      confirmLeave(async () => {
        await queryClient.cancelQueries();
        queryClient.clear();
        clearCatalogEtagCache();

        const prefix = `/c/${company.code}`;
        const suffix = location.pathname.startsWith(prefix)
          ? location.pathname.slice(prefix.length)
          : "";
        navigate(`/c/${targetCode}${suffix}${location.search}`);
      });
    },
    [company.code, confirmLeave, location.pathname, location.search, navigate, queryClient],
  );

  const value = useMemo<CompanyContextValue>(
    () => ({ company, memberships, switchCompany }),
    [company, memberships, switchCompany],
  );

  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>;
}

export function useCompany(): CompanyContextValue {
  const ctx = useContext(CompanyContext);
  if (!ctx) {
    throw new Error("useCompany must be used within CompanyProvider");
  }
  return ctx;
}
