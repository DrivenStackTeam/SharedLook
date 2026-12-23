import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

// Design System v2 buttons: 52px pills. Primary is ink, secondary is a white
// pill with the field border, ghost is borderless and 44px. "on-ink" is the
// paper-coloured primary for ink milestone screens.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-full text-button whitespace-nowrap transition-colors outline-none select-none focus-visible:shadow-focus-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        default: "bg-ink text-paper hover:bg-ink/90 active:translate-y-px",
        secondary:
          "border border-field bg-surface text-ink hover:bg-readonly active:translate-y-px",
        ghost: "text-ink hover:bg-segment active:translate-y-px",
        destructive:
          "bg-error text-white hover:bg-error/90 active:translate-y-px",
        link: "text-deep-green underline-offset-4 hover:underline",
        "on-ink": "bg-app text-ink hover:bg-app/90 active:translate-y-px",
        "ghost-on-ink": "text-paper hover:bg-ink-raised active:translate-y-px",
      },
      size: {
        default: "h-[52px] px-6",
        sm: "h-11 px-6",
        icon: "size-11 rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
