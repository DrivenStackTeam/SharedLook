import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// Empty state for any list: a soft icon disc, one line of words, and an
// optional action under it.
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line px-6 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-segment text-grey">
        <Icon size={22} strokeWidth={1.75} />
      </span>
      <div>
        <p className="text-label text-ink">{title}</p>
        {hint !== undefined && (
          <p className="mt-1 text-secondary text-grey">{hint}</p>
        )}
      </div>
      {action}
    </div>
  );
}
