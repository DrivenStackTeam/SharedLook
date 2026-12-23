import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";

// Bottom sheet (F10, F36): dark scrim, white panel with a grab handle and a
// 22px title. On desktop widths the panel centres instead of docking to the
// bottom edge.
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-ink/50"
      />
      <div className="relative flex max-h-[75dvh] w-full flex-col rounded-t-3xl bg-surface shadow-sheet sm:max-h-[32rem] sm:max-w-[420px] sm:rounded-3xl">
        <div className="mx-auto mt-2 h-[5px] w-9 shrink-0 rounded-full bg-control-off sm:invisible" />
        <div className="flex shrink-0 items-center justify-between px-6 pt-4 pb-2">
          <h2 className="text-heading text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-11 items-center justify-center rounded-full text-ink outline-none hover:bg-segment focus-visible:shadow-focus-ring"
          >
            <X size={24} strokeWidth={1.75} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          {children}
        </div>
      </div>
    </div>
  );
}
