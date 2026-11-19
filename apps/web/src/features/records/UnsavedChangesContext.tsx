import {
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface UnsavedChangesContextValue {
  isDirty: boolean;
  setFormDirty: (dirty: boolean) => void;
  confirmLeave: (onProceed: () => void | Promise<void>) => void;
  isGuardBypassed: () => boolean;
}

const UnsavedChangesContext = createContext<UnsavedChangesContextValue>({
  isDirty: false,
  setFormDirty: () => {},
  confirmLeave: (onProceed) => {
    void onProceed();
  },
  isGuardBypassed: () => false,
});

export function UnsavedChangesProvider({ children }: { children: ReactNode }): ReactElement {
  const { t } = useTranslation();
  const [isDirty, setIsDirty] = useState(false);
  const isDirtyRef = useRef(false);
  const bypassRef = useRef(false);
  const pendingActionRef = useRef<(() => void | Promise<void>) | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);

  const setFormDirty = useCallback((dirty: boolean) => {
    isDirtyRef.current = dirty;
    if (dirty) {
      bypassRef.current = false;
    }
    setIsDirty(dirty);
  }, []);

  const isGuardBypassed = useCallback(() => bypassRef.current, []);

  const confirmLeave = useCallback((onProceed: () => void | Promise<void>) => {
    if (!isDirtyRef.current) {
      void onProceed();
      return;
    }
    pendingActionRef.current = onProceed;
    setPromptOpen(true);
  }, []);

  const handleStay = (): void => {
    pendingActionRef.current = null;
    setPromptOpen(false);
  };

  const handleLeave = (): void => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    bypassRef.current = true;
    isDirtyRef.current = false;
    setIsDirty(false);
    setPromptOpen(false);
    if (action) {
      void action();
    }
  };

  const value = useMemo<UnsavedChangesContextValue>(
    () => ({ isDirty, setFormDirty, confirmLeave, isGuardBypassed }),
    [isDirty, setFormDirty, confirmLeave, isGuardBypassed],
  );

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      <Dialog
        open={promptOpen}
        onOpenChange={(open) => {
          if (!open) {
            handleStay();
          }
        }}
      >
        <DialogContent data-testid="unsaved-changes-dialog">
          <DialogHeader>
            <DialogTitle>{t("form.unsavedDialog.title")}</DialogTitle>
            <DialogDescription>{t("form.unsavedDialog.description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              data-testid="unsaved-stay-btn"
              onClick={handleStay}
            >
              {t("form.actions.stay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="unsaved-leave-btn"
              onClick={handleLeave}
            >
              {t("form.actions.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </UnsavedChangesContext.Provider>
  );
}

export function useUnsavedChanges(): UnsavedChangesContextValue {
  return useContext(UnsavedChangesContext);
}
