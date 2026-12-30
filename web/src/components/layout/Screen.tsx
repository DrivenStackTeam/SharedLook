import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// Phone-first screen frame. On a phone it fills the viewport; on desktop it
// becomes a centred card on a muted background. Structure: an optional top
// bar (step header / back row), a scrolling body, and a footer pinned to the
// bottom for the primary actions — matching the Figma frames.
// width "wide" keeps the phone layout on mobile but lets the card grow on
// desktop — for the project pages, which hold lists and tables.
export default function Screen({
  top,
  children,
  footer,
  ink = false,
  width = "phone",
}: {
  top?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  ink?: boolean;
  width?: "phone" | "wide";
}) {
  return (
    <main
      className={cn(
        "min-h-dvh sm:flex sm:items-center sm:justify-center sm:bg-segment sm:px-6 sm:py-10",
        ink ? "bg-ink" : "bg-app",
      )}
    >
      <div
        className={cn(
          "flex min-h-dvh w-full flex-col sm:min-h-[720px] sm:rounded-3xl sm:border sm:shadow-sheet",
          width === "wide" ? "sm:w-full sm:max-w-2xl" : "sm:w-[420px]",
          ink ? "bg-ink sm:border-ink-raised" : "bg-app sm:border-line",
        )}
      >
        {top}
        <div className="flex min-h-0 flex-1 flex-col px-6 pt-5 pb-6">
          {children}
        </div>
        {footer !== undefined && (
          <div className="shrink-0 px-6 pt-3 pb-10 sm:pb-6">{footer}</div>
        )}
      </div>
    </main>
  );
}
