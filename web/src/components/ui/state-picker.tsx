import { US_STATES } from "@sharedlook/shared";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";

import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

// US state picker (F09/F10): a field-look trigger that opens a sheet with
// the full list. The selected state shows bold with a deep-green check.
export function StatePicker({
  value,
  onChange,
  error,
}: {
  value: string | null;
  onChange: (code: string) => void;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = US_STATES.find((s) => s.code === value);
  const hasError = error !== undefined && error !== "";

  return (
    <div className="flex w-full flex-col gap-1.5">
      <span className="text-label text-ink">State</span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn(
          "flex h-[52px] items-center gap-3 rounded-lg border bg-surface px-4 text-left outline-none transition-colors",
          hasError
            ? "border-[1.5px] border-error px-[15.5px]"
            : "border-field focus-visible:border-deep-green focus-visible:shadow-focus-ring",
        )}
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-[16px] leading-6",
            selected !== undefined ? "text-ink" : "text-placeholder",
          )}
        >
          {selected?.name ?? "Select"}
        </span>
        <ChevronDown size={22} strokeWidth={1.75} className="shrink-0 text-grey" />
      </button>
      {hasError && <p className="text-caption text-error">{error}</p>}

      <Sheet open={open} onClose={() => setOpen(false)} title="State">
        <ul>
          {US_STATES.map((state, i) => {
            const isSelected = state.code === value;
            return (
              <li
                key={state.code}
                className={cn(i > 0 && "border-t border-line")}
              >
                <button
                  type="button"
                  onClick={() => {
                    onChange(state.code);
                    setOpen(false);
                  }}
                  className="flex h-14 w-full items-center justify-between gap-3 text-left outline-none focus-visible:shadow-focus-ring"
                >
                  <span
                    className={cn(
                      "text-[16px] leading-6 text-ink",
                      isSelected && "font-semibold",
                    )}
                  >
                    {state.name}
                  </span>
                  {isSelected && (
                    <Check
                      size={22}
                      strokeWidth={1.75}
                      className="text-deep-green"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </div>
  );
}
