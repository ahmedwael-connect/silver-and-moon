import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface KeyboardShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUT_ITEMS = [
  { keys: "/", labelKey: "shortcuts.focusSearch" },
  { keys: "n", labelKey: "shortcuts.newRecord" },
  { keys: "j / k", labelKey: "shortcuts.navigateRows" },
  { keys: "Enter", labelKey: "shortcuts.openFocused" },
  { keys: "x", labelKey: "shortcuts.selectFocused" },
  { keys: "Cmd/Ctrl + K", labelKey: "shortcuts.commandPalette" },
  { keys: "Cmd/Ctrl + S", labelKey: "shortcuts.saveRecord" },
  { keys: "Cmd/Ctrl + Shift + S", labelKey: "shortcuts.saveAndNew" },
  { keys: "?", labelKey: "shortcuts.showHelp" },
] as const;

export function KeyboardShortcutsDialog({
  open,
  onOpenChange,
}: KeyboardShortcutsDialogProps): ReactElement {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="keyboard-shortcuts-dialog">
        <DialogHeader>
          <DialogTitle>{t("shortcuts.title")}</DialogTitle>
          <DialogDescription>{t("shortcuts.description")}</DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border text-sm">
          {SHORTCUT_ITEMS.map((item) => (
            <li key={item.keys} className="flex items-center justify-between py-2">
              <span className="text-foreground">{t(item.labelKey)}</span>
              <kbd
                dir="ltr"
                className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground"
              >
                {item.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
