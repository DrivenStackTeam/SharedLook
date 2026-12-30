import { cn } from "@/lib/utils";

// Underline tab row (project page A3): plain text tabs, the active one in ink
// with a 2px underline, the rest grey. Scrolls sideways on narrow screens.
export function TabRow<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="flex gap-6 overflow-x-auto border-b border-line"
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              "-mb-px shrink-0 border-b-2 pt-1 pb-2.5 text-[15px] leading-5 outline-none focus-visible:shadow-focus-ring",
              active
                ? "border-ink font-semibold text-ink"
                : "border-transparent font-medium text-grey hover:text-ink",
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
