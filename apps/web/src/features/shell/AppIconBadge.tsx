import type { AppIconConfig, PresetAppIcon } from "@erp/shared";
import {
  AppWindow,
  BarChart3,
  Box,
  Briefcase,
  Building2,
  Calculator,
  Calendar,
  CheckSquare,
  ClipboardList,
  Clock,
  Coins,
  Compass,
  Contact,
  CreditCard,
  Database,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe,
  Handshake,
  Headphones,
  HeartPulse,
  Home,
  Inbox,
  Layers,
  LayoutGrid,
  LifeBuoy,
  LineChart,
  Lock,
  type LucideIcon,
  Mail,
  MapPin,
  Megaphone,
  MessageSquare,
  Package,
  Percent,
  PieChart,
  Receipt,
  Repeat,
  Scale,
  Send,
  Server,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Tag,
  Truck,
  Users,
  Wallet,
  Warehouse,
  Wrench,
} from "lucide-react";
import type { ReactElement } from "react";
import { cn } from "@/lib/utils";

export const PRESET_ICON_COMPONENTS: Record<PresetAppIcon, LucideIcon> = {
  AppWindow,
  BarChart3,
  Box,
  Briefcase,
  Building2,
  Calculator,
  Calendar,
  CheckSquare,
  ClipboardList,
  Clock,
  Coins,
  Compass,
  Contact,
  CreditCard,
  Database,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe,
  Handshake,
  Headphones,
  HeartPulse,
  Home,
  Inbox,
  Layers,
  LayoutGrid,
  LifeBuoy,
  LineChart,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  MessageSquare,
  Package,
  Percent,
  PieChart,
  Receipt,
  Repeat,
  Scale,
  Send,
  Server,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Tag,
  Truck,
  Users,
  Wallet,
  Warehouse,
  Wrench,
};

export interface AppIconBadgeProps {
  iconConfig: AppIconConfig;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AppIconBadgeProps["size"]>, string> = {
  sm: "h-7 w-7",
  md: "h-10 w-10",
  lg: "h-14 w-14",
  xl: "h-16 w-16",
};

const ICON_SIZE_CLASSES: Record<NonNullable<AppIconBadgeProps["size"]>, string> = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-7 w-7",
  xl: "h-8 w-8",
};

export function AppIconBadge({
  iconConfig,
  size = "md",
  className,
}: AppIconBadgeProps): ReactElement {
  const containerClasses = cn(
    "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border/40 shadow-sm",
    SIZE_CLASSES[size],
    className,
  );

  if (iconConfig.kind === "upload") {
    return (
      <span
        className={containerClasses}
        style={iconConfig.bgColor ? { backgroundColor: iconConfig.bgColor } : undefined}
      >
        <img
          src={`data:${iconConfig.mimeType};base64,${iconConfig.dataBase64}`}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  const IconComponent = PRESET_ICON_COMPONENTS[iconConfig.icon] ?? AppWindow;

  return (
    <span
      className={containerClasses}
      style={{
        backgroundColor: iconConfig.bgColor,
        color: iconConfig.color,
      }}
    >
      <IconComponent className={ICON_SIZE_CLASSES[size]} aria-hidden="true" />
    </span>
  );
}
