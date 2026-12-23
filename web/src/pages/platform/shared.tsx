import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

// Building blocks for Teresa's plain desktop tables and forms.

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="text-heading text-ink">{children}</h1>;
}

const STATUS_STYLES: Record<string, string> = {
  active: "bg-success-soft text-on-success",
  pending_activation: "bg-warning-soft text-on-warning",
  suspended: "bg-error-soft text-on-error",
  closed: "bg-neutral-soft text-body",
};

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  pending_activation: "Pending activation",
  suspended: "Suspended",
  closed: "Closed",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-block rounded-full px-2.5 py-0.5 text-caption",
        STATUS_STYLES[status] ?? "bg-neutral-soft text-body",
      )}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="mt-5 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
      <table className="w-full text-left">
        <thead>
          <tr>
            {head.map((label) => (
              <th
                key={label}
                className="px-4 py-3 text-overline whitespace-nowrap text-grey"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Td({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <td className={cn("border-t border-line px-4 py-3 text-secondary text-body", className)}>
      {children}
    </td>
  );
}

// One place to render loading and failure for the platform queries. A 404
// means "you're not a platform admin" by design, so it stays a plain
// not-found, revealing nothing.
export function QueryGate<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) {
    return <p className="mt-6 text-secondary text-grey">Loading…</p>;
  }
  if (query.isError) {
    const error = query.error;
    if (error instanceof ApiError && error.status === 404) {
      return <p className="mt-6 text-body-lg text-ink">Not found.</p>;
    }
    return (
      <p className="mt-6 text-secondary text-error">
        {error instanceof ApiError ? error.message : "Something went wrong — please try again."}
      </p>
    );
  }
  return <>{children(query.data)}</>;
}
