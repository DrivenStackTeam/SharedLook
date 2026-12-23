import { ChevronLeft } from "lucide-react";

// Top bar with only a back chevron (reset flow, screens without steps).
export function BackBar({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex h-11 shrink-0 items-center pl-2">
      <button
        type="button"
        onClick={onBack}
        aria-label="Back"
        className="flex size-11 items-center justify-center rounded-full text-ink outline-none hover:bg-segment focus-visible:shadow-focus-ring"
      >
        <ChevronLeft size={24} strokeWidth={1.75} />
      </button>
    </div>
  );
}
