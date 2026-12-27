import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { type AuthMeUser, fetchMe, loginRequest, logoutRequest } from "@/lib/api/auth";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { configureApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/errors";

export interface AuthContextValue {
  user: AuthMeUser | null;
  isBooting: boolean;
  login: (email: string, password: string, database?: string) => Promise<AuthMeUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthMeUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }): ReactElement {
  const [user, setUser] = useState<AuthMeUser | null>(null);
  const [isBooting, setIsBooting] = useState(true);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { confirmLeave } = useUnsavedChanges();

  const handleUnauthorized = useCallback(() => {
    setUser(null);
    queryClient.clear();
    clearCatalogEtagCache();

    if (location.pathname !== "/login") {
      const returnTo = `${location.pathname}${location.search}`;
      navigate(`/login?returnTo=${encodeURIComponent(returnTo)}`, { replace: true });
    }
  }, [location.pathname, location.search, navigate, queryClient]);

  useEffect(() => {
    configureApiClient({ onUnauthorized: handleUnauthorized });
    return () => {
      configureApiClient({});
    };
  }, [handleUnauthorized]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function bootstrap(): Promise<void> {
      try {
        const me = await fetchMe({
          signal: controller.signal,
          skipUnauthorizedRedirect: true,
        });
        if (active) {
          setUser(me);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (active && err instanceof ApiError && err.status === 401) {
          setUser(null);
        }
      } finally {
        if (active) {
          setIsBooting(false);
        }
      }
    }

    void bootstrap();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const login = useCallback(
    async (email: string, password: string, database?: string): Promise<AuthMeUser> => {
      const me = await loginRequest(email, password, database);
      await queryClient.cancelQueries();
      queryClient.clear();
      clearCatalogEtagCache();
      setUser(me);
      return me;
    },
    [queryClient],
  );

  const logout = useCallback(async (): Promise<void> => {
    confirmLeave(async () => {
      try {
        await logoutRequest();
      } finally {
        setUser(null);
        await queryClient.cancelQueries();
        queryClient.clear();
        clearCatalogEtagCache();
        navigate("/login", { replace: true });
      }
    });
  }, [confirmLeave, navigate, queryClient]);

  const refreshUser = useCallback(async (): Promise<AuthMeUser | null> => {
    const me = await fetchMe({ skipUnauthorizedRedirect: true });
    if (user?.database && me.database && me.database !== user.database) {
      await queryClient.cancelQueries();
      queryClient.clear();
      clearCatalogEtagCache();
    }
    setUser(me);
    return me;
  }, [queryClient, user?.database]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, isBooting, login, logout, refreshUser }),
    [user, isBooting, login, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
