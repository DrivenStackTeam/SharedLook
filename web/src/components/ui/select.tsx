import { ChevronDown } from "lucide-react";
import { useId } from "react";
import type * as React from "react";

import { cn } from "@/lib/utils";

// A native select dressed as a Design System v2 field: label above, 52px box,
// radius 12, chevron on the right. Native, so it works with one thumb on a
// phone and needs no extra library.
export function SelectField({
  label,
  options,
  error,
  placeholder,
  className,
  id,
  value,
  ...props
}: Omit<React.ComponentProps<"select">, "children"> & {
  label?: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  error?: string;
  placeholder?: string;
}) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const hasError = error !== undefined && error !== "";

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      {label !== undefined && (
        <label htmlFor={selectId} className="text-label text-ink">
          {label}
        </label>
      )}
      <div
        className={cn(
          "relative flex h-[52px] items-center rounded-lg border bg-surface transition-colors",
          hasError
            ? "border-[1.5px] border-error"
            : "border-field focus-within:border-deep-green focus-within:shadow-focus-ring",
        )}
      >
        <select
          id={selectId}
          aria-invalid={hasError || undefined}
          value={value}
          className={cn(
            "h-full w-full appearance-none bg-transparent pr-11 pl-4 text-[16px] leading-6 outline-none",
            value === "" ? "text-placeholder" : "text-ink",
          )}
          {...props}
        >
          {placeholder !== undefined && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={22}
          strokeWidth={1.75}
          className="pointer-events-none absolute right-4 text-grey"
        />
      </div>
      {hasError && <p className="text-caption text-error">{error}</p>}
    </div>
  );
}
