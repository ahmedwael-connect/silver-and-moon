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
import { useAuth } from "./AuthContext";

const STORAGE_KEY = "erp:devMode";

function readStoredDevMode(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export interface DeveloperModeContextValue {
  canUseDevMode: boolean;
  devMode: boolean;
  setDevMode: (enabled: boolean) => void;
  toggleDevMode: () => void;
}

const DeveloperModeContext = createContext<DeveloperModeContextValue | null>(null);

export function DeveloperModeProvider({ children }: { children: ReactNode }): ReactElement {
  const { user } = useAuth();
  const canUseDevMode = Boolean(user?.canUseDevMode) || Boolean(user?.roles.includes("admin"));
  const [storedEnabled, setStoredEnabled] = useState<boolean>(() => readStoredDevMode());

  useEffect(() => {
    if (!canUseDevMode && storedEnabled) {
      setStoredEnabled(false);
      try {
        window.localStorage.setItem(STORAGE_KEY, "false");
      } catch {
        // Ignore storage errors
      }
    }
  }, [canUseDevMode, storedEnabled]);

  const setDevMode = useCallback(
    (enabled: boolean) => {
      if (!canUseDevMode) {
        return;
      }
      setStoredEnabled(enabled);
      try {
        window.localStorage.setItem(STORAGE_KEY, enabled ? "true" : "false");
      } catch {
        // Ignore storage errors
      }
    },
    [canUseDevMode],
  );

  const toggleDevMode = useCallback(() => {
    setDevMode(!storedEnabled);
  }, [setDevMode, storedEnabled]);

  const value = useMemo<DeveloperModeContextValue>(
    () => ({
      canUseDevMode,
      devMode: canUseDevMode && storedEnabled,
      setDevMode,
      toggleDevMode,
    }),
    [canUseDevMode, storedEnabled, setDevMode, toggleDevMode],
  );

  return <DeveloperModeContext.Provider value={value}>{children}</DeveloperModeContext.Provider>;
}

export function useDeveloperMode(): DeveloperModeContextValue {
  const ctx = useContext(DeveloperModeContext);
  if (!ctx) {
    throw new Error("useDeveloperMode must be used within DeveloperModeProvider");
  }
  return ctx;
}
