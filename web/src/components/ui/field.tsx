import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import type * as React from "react";

import { cn } from "@/lib/utils";

// Design System v2 field: label above (14 Medium), 52px input, radius 12,
// optional leading icon and trailing control, error message in words below.
// The border and focus ring live on the wrapper so icons sit inside the box.

export interface FieldProps
  extends Omit<React.ComponentProps<"input">, "size"> {
  label?: string;
  /** Shows a grey "Optional" caption on the label row. */
  optional?: boolean;
  /** Error text under the field; also turns the border red. */
  error?: string;
  /** Grey helper text under the field (hidden while an error shows). */
  hint?: string;
  leadingIcon?: ReactNode;
  trailing?: ReactNode;
}

export function Field({
  label,
  optional = false,
  error,
  hint,
  leadingIcon,
  trailing,
  className,
  id,
  ...props
}: FieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hasError = error !== undefined && error !== "";

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      {label !== undefined && (
        <div className="flex items-baseline justify-between">
          <label htmlFor={inputId} className="text-label text-ink">
            {label}
          </label>
          {optional && <span className="text-caption text-grey">Optional</span>}
        </div>
      )}
      <div
        className={cn(
          "flex h-[52px] items-center gap-3 rounded-lg border bg-surface px-4 transition-colors",
          hasError
            ? "border-[1.5px] border-error px-[15.5px]"
            : "border-field focus-within:border-deep-green focus-within:shadow-focus-ring",
        )}
      >
        {leadingIcon !== undefined && (
          <span className="shrink-0 text-grey [&_svg]:size-5">
            {leadingIcon}
          </span>
        )}
        <input
          id={inputId}
          aria-invalid={hasError || undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] leading-6 text-ink outline-none placeholder:text-placeholder"
          {...props}
        />
        {trailing !== undefined && <span className="shrink-0">{trailing}</span>}
      </div>
      {hasError ? (
        <p className="text-caption text-error">{error}</p>
      ) : hint !== undefined ? (
        <p className="text-caption text-grey">{hint}</p>
      ) : null}
    </div>
  );
}

// Password field with the show/hide eye. Figma: eye = hidden (tap to show),
// crossed eye = visible (tap to hide).
export function PasswordField(props: Omit<FieldProps, "type" | "trailing">) {
  const [visible, setVisible] = useState(false);

  return (
    <Field
      {...props}
      type={visible ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="flex size-8 items-center justify-center rounded-full text-grey outline-none hover:text-ink focus-visible:shadow-focus-ring"
        >
          {visible ? (
            <EyeOff size={22} strokeWidth={1.75} />
          ) : (
            <Eye size={22} strokeWidth={1.75} />
          )}
        </button>
      }
    />
  );
}

// The three password rules, shown under the password field. Met rules turn
// deep green; after a failed submit the unmet ones turn red.
export const PASSWORD_RULES: ReadonlyArray<{
  label: string;
  test: (value: string) => boolean;
}> = [
  { label: "8+ characters", test: (v) => v.length >= 8 },
  { label: "A letter", test: (v) => /[a-zA-Z]/.test(v) },
  { label: "A number", test: (v) => /\d/.test(v) },
];

export function passwordMeetsRules(value: string): boolean {
  return PASSWORD_RULES.every((rule) => rule.test(value));
}

export function PasswordChecklist({
  value,
  showErrors = false,
}: {
  value: string;
  showErrors?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-1">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(value);
        return (
          <span
            key={rule.label}
            className={cn(
              "inline-flex items-center gap-1.5 text-[13px] leading-[18px] font-medium",
              met
                ? "text-deep-green"
                : showErrors
                  ? "text-error"
                  : "text-grey",
            )}
          >
            <svg
              viewBox="0 0 15 15"
              className="size-[15px]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M2.5 8l3.5 3.5L12.5 4" />
            </svg>
            {rule.label}
          </span>
        );
      })}
    </div>
  );
}
