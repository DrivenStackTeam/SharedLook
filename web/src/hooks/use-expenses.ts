import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/hooks/use-auth";
import { canEditJobs } from "@/hooks/use-jobs";
import { supabase } from "@/lib/supabase";

export function expensesListKey(projectId: string | undefined) {
  return ["expenses", "list", projectId] as const;
}

export interface ExpenseItem {
  id: string;
  supplier: string | null;
  amountCents: number;
  currency: string;
  spentOn: string | null;
  createdAt: string;
}

async function fetchExpenses(projectId: string): Promise<ExpenseItem[]> {
  const { data, error } = await supabase
    .from("expenses")
    .select("id, supplier, amount_cents, currency, spent_on, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data.map((row) => ({
    id: row.id,
    supplier: row.supplier,
    amountCents: row.amount_cents,
    currency: row.currency,
    spentOn: row.spent_on,
    createdAt: row.created_at,
  }));
}

// Owner and office only: crew never see money. RLS returns them no rows
// anyway; the hook stays disabled so the app never asks.
export function useExpenses(projectId: string | undefined) {
  const { membership } = useAuth();
  return useQuery({
    queryKey: expensesListKey(projectId),
    enabled:
      projectId !== undefined &&
      membership !== null &&
      canEditJobs(membership.role),
    queryFn: () => (projectId === undefined ? [] : fetchExpenses(projectId)),
  });
}

// One total per currency, in the order the currencies first appear. Money is
// stored in cents with its currency, so totals never mix currencies.
export function expenseTotals(
  expenses: ExpenseItem[],
): { currency: string; cents: number }[] {
  const sums = new Map<string, number>();
  for (const expense of expenses) {
    sums.set(
      expense.currency,
      (sums.get(expense.currency) ?? 0) + expense.amountCents,
    );
  }
  return [...sums.entries()].map(([currency, cents]) => ({ currency, cents }));
}
