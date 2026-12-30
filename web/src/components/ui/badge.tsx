import { cn } from "@/lib/utils";

// Status chip (A2–A6): a small soft-tinted pill. Tones map to the note
// palette: neutral (locked/unassigned), warning (waiting), success (done),
// error (problem).
const TONES = {
  neutral: "bg-neutral-soft text-body",
  warning: "bg-warning-soft text-warning-text",
  success: "bg-success-soft text-on-success",
  error: "bg-error-soft text-on-error",
} as const;

export type BadgeTone = keyof typeof TONES;

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[13px] leading-[18px] font-medium whitespace-nowrap",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
