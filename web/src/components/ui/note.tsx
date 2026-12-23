import {
  CircleAlert,
  CircleCheck,
  Clock,
  Info,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// Design System v2 note: a soft-tinted rounded box with an 18px icon and
// 14px text. Tones match Figma: info (neutral), success, warning, error.
const TONES: Record<
  "info" | "success" | "warning" | "error",
  { box: string; icon: LucideIcon }
> = {
  info: { box: "bg-neutral-soft text-body", icon: Info },
  success: { box: "bg-success-soft text-on-success", icon: CircleCheck },
  warning: { box: "bg-warning-soft text-on-warning", icon: Clock },
  error: { box: "bg-error-soft text-on-error", icon: CircleAlert },
};

export function Note({
  tone = "info",
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  const { box, icon: Icon } = TONES[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-lg px-3.5 py-3",
        box,
        className,
      )}
    >
      <Icon size={18} strokeWidth={1.75} className="mt-px shrink-0" />
      <p className="min-w-0 flex-1 text-secondary">{children}</p>
    </div>
  );
}
