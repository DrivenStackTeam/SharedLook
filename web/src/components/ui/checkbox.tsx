import { CheckIcon } from "lucide-react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

// Design System v2 checkbox: 22px, radius 6, ink fill with a white check.
function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative flex size-[22px] shrink-0 items-center justify-center rounded-sm border border-field bg-surface transition-colors outline-none after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-deep-green focus-visible:shadow-focus-ring disabled:cursor-not-allowed disabled:opacity-50 data-checked:border-ink data-checked:bg-ink data-checked:text-paper",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3.5"
      >
        <CheckIcon strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
