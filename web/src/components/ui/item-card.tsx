import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// The rounded list card the Figma screens use everywhere (A2–A6): white card,
// optional leading tile, a title with one or two caption lines, a trailing
// chip, and a chevron when it opens something.
export function ItemCard({
  leading,
  title,
  caption,
  trailing,
  chevron = false,
  onClick,
  className,
}: {
  leading?: ReactNode;
  title: ReactNode;
  caption?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <>
      {leading !== undefined && <span className="shrink-0">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-headline text-ink">{title}</span>
        {caption !== undefined && (
          <span className="mt-0.5 block text-secondary text-grey">
            {caption}
          </span>
        )}
      </span>
      {trailing !== undefined && <span className="shrink-0">{trailing}</span>}
      {chevron && (
        <ChevronRight
          size={20}
          strokeWidth={1.75}
          className="shrink-0 text-grey"
        />
      )}
    </>
  );

  const frame = cn(
    "flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3.5 shadow-card",
    className,
  );

  if (onClick !== undefined) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          frame,
          "text-left outline-none hover:bg-selected focus-visible:shadow-focus-ring",
        )}
      >
        {body}
      </button>
    );
  }
  return <div className={frame}>{body}</div>;
}

// The round initials tile the project list uses.
export function InitialsTile({ text }: { text: string }) {
  return (
    <span className="flex size-10 items-center justify-center rounded-full bg-highlight text-caption font-semibold text-ink">
      {text}
    </span>
  );
}
