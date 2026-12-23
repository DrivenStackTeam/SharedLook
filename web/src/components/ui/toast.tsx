import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";

// Small in-house toast (no extra library): a dark pill near the bottom of
// the screen that fades after a few seconds. show() replaces any toast
// already visible.
interface ToastContextValue {
  show: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (ctx === null) {
    throw new Error("useToast must be used inside <ToastProvider>.");
  }
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const show = useCallback((next: string) => {
    window.clearTimeout(timer.current);
    setMessage(next);
    timer.current = window.setTimeout(() => setMessage(null), 3500);
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      {message !== null && (
        <div className="pointer-events-none fixed inset-x-0 bottom-10 z-[60] flex justify-center px-6">
          <div
            role="status"
            className="max-w-full rounded-full bg-ink px-5 py-3 text-secondary text-paper shadow-sheet"
          >
            {message}
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}
