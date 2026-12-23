import { ChevronLeft } from "lucide-react";

import { cn } from "@/lib/utils";

// "Step n of 5" header used across sign-up and onboarding: back chevron on
// the left, step counter on the right, five progress segments underneath.
export const TOTAL_STEPS = 5;

export function StepHeader({
  step,
  onBack,
}: {
  step: number;
  onBack?: () => void;
}) {
  return (
    <div className="shrink-0">
      <div className="flex h-11 items-center justify-between pr-3 pl-2">
        {onBack !== undefined ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex size-11 items-center justify-center rounded-full text-ink outline-none hover:bg-segment focus-visible:shadow-focus-ring"
          >
            <ChevronLeft size={24} strokeWidth={1.75} />
          </button>
        ) : (
          <span className="size-11" />
        )}
        <p className="text-caption text-grey">
          Step {step} of {TOTAL_STEPS}
        </p>
      </div>
      <div className="mt-0.5 flex h-1 items-center gap-1 px-6">
        {Array.from({ length: TOTAL_STEPS }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-1 min-w-0 flex-1 rounded-[2px]",
              i < step ? "bg-deep-green" : "bg-line",
            )}
          />
        ))}
      </div>
    </div>
  );
}
