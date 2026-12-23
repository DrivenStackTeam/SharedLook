import { useRef } from "react";

import { cn } from "@/lib/utils";

// Six-box verification code entry (F08). One input per digit: typing moves
// forward, backspace moves back, pasting a whole code fills every box.
export function CodeInput({
  length = 6,
  value,
  onChange,
  error = false,
  disabled = false,
}: {
  length?: number;
  value: string;
  onChange: (next: string) => void;
  error?: boolean;
  disabled?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  const digits = Array.from({ length }, (_, i) => value[i] ?? "");

  function setDigit(index: number, digit: string) {
    const next = digits.slice();
    next[index] = digit;
    onChange(next.join("").slice(0, length));
  }

  function handleChange(index: number, raw: string) {
    const typed = raw.replace(/\D/g, "");
    if (typed === "") {
      setDigit(index, "");
      return;
    }
    if (typed.length > 1) {
      // A paste: distribute from this box onward.
      const next = digits.slice();
      for (let i = 0; i < typed.length && index + i < length; i += 1) {
        next[index + i] = typed[i];
      }
      onChange(next.join("").slice(0, length));
      refs.current[Math.min(index + typed.length, length - 1)]?.focus();
      return;
    }
    setDigit(index, typed);
    refs.current[Math.min(index + 1, length - 1)]?.focus();
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent) {
    if (e.key === "Backspace" && digits[index] === "" && index > 0) {
      refs.current[index - 1]?.focus();
    }
  }

  return (
    <div className="flex gap-2">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={digit}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onFocus={(e) => e.target.select()}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1} of ${length}`}
          className={cn(
            "h-[60px] min-w-0 flex-1 rounded-lg border bg-surface text-center text-[28px] font-semibold text-ink caret-deep-green outline-none transition-colors",
            error
              ? "border-error"
              : "border-field focus:border-deep-green focus:shadow-focus-ring",
          )}
        />
      ))}
    </div>
  );
}
