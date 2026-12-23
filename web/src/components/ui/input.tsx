import type * as React from "react";

import { cn } from "@/lib/utils";

// Bare input in the Design System v2 field style: 52px tall, radius 12,
// 16px text (no iOS zoom), deep-green focus with the soft ring.
// Inputs with icons or trailing buttons use <Field> instead.
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-[52px] w-full min-w-0 rounded-lg border border-field bg-surface px-4 text-[16px] leading-6 text-ink transition-colors outline-none placeholder:text-placeholder focus-visible:border-deep-green focus-visible:shadow-focus-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-readonly aria-invalid:border-error",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
