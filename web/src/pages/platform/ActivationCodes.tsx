import {
  WORKSPACE_PLANS,
  type CreatedActivationCode,
  type PlatformActivationCodeRow,
} from "@sharedlook/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { PageTitle, QueryGate, Table, Td } from "./shared";

function codeStatus(code: PlatformActivationCodeRow): string {
  if (code.revokedAt !== null) return "Revoked";
  if (code.useCount >= code.maxUses) return "Used up";
  if (code.expiresAt !== null && new Date(code.expiresAt) < new Date()) {
    return "Expired";
  }
  return "Active";
}

export default function PlatformActivationCodes() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [label, setLabel] = useState("");
  const [plan, setPlan] = useState<string>("pilot");
  const [seats, setSeats] = useState("20");
  const [uses, setUses] = useState("1");
  const [days, setDays] = useState("30");
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedActivationCode | null>(null);

  const query = useQuery({
    queryKey: ["platform", "activation-codes"],
    queryFn: () => apiGet<PlatformActivationCodeRow[]>("/platform/activation-codes"),
  });

  const create = useMutation({
    mutationFn: () =>
      apiPost<CreatedActivationCode>("/platform/activation-codes", {
        label: label.trim(),
        plan,
        ...(seats.trim() !== "" && { seatLimit: Number(seats) }),
        ...(uses.trim() !== "" && { maxUses: Number(uses) }),
        ...(days.trim() !== "" && { expiresInDays: Number(days) }),
      }),
    onSuccess: async (result) => {
      setCreated(result);
      setFormError(null);
      setLabel("");
      await queryClient.invalidateQueries({
        queryKey: ["platform", "activation-codes"],
      });
    },
    onError: (error) => {
      setFormError(
        error instanceof ApiError ? error.message : "Something went wrong — please try again.",
      );
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) =>
      apiPost(`/platform/activation-codes/${id}/revoke`, {}),
    onSuccess: async () => {
      toast.show("Code revoked.");
      await queryClient.invalidateQueries({
        queryKey: ["platform", "activation-codes"],
      });
    },
    onError: (error) => {
      toast.show(
        error instanceof ApiError ? error.message : "Something went wrong — please try again.",
      );
    },
  });

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast.show("Code copied.");
    } catch {
      toast.show("Couldn't copy — select the code and copy it by hand.");
    }
  }

  const inputClass =
    "h-10 rounded-lg border border-field bg-surface px-3 text-secondary text-ink outline-none placeholder:text-placeholder focus:border-deep-green focus:shadow-focus-ring";

  return (
    <>
      <PageTitle>Activation codes</PageTitle>

      <form
        className="mt-5 rounded-xl border border-line bg-surface p-5 shadow-card"
        onSubmit={(event) => {
          event.preventDefault();
          if (label.trim() === "") {
            setFormError("A label is required.");
            return;
          }
          create.mutate();
        }}
      >
        <h2 className="text-headline text-ink">New code</h2>
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-label text-ink">Label</span>
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Westbridge pilot"
              className={`${inputClass} w-64`}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-label text-ink">Plan</span>
            <select
              value={plan}
              onChange={(event) => setPlan(event.target.value)}
              className={`${inputClass} w-40`}
            >
              {WORKSPACE_PLANS.map((p) => (
                <option key={p} value={p}>
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-label text-ink">Seats</span>
            <input
              value={seats}
              onChange={(event) => setSeats(event.target.value)}
              inputMode="numeric"
              className={`${inputClass} w-20`}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-label text-ink">Uses</span>
            <input
              value={uses}
              onChange={(event) => setUses(event.target.value)}
              inputMode="numeric"
              className={`${inputClass} w-20`}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-label text-ink">Expires in days</span>
            <input
              value={days}
              onChange={(event) => setDays(event.target.value)}
              inputMode="numeric"
              className={`${inputClass} w-28`}
            />
          </label>
          <Button size="sm" type="submit" disabled={create.isPending}>
            {create.isPending ? "Creating…" : "Create code"}
          </Button>
        </div>
        {formError !== null && (
          <p className="mt-3 text-caption text-error">{formError}</p>
        )}

        {created !== null && (
          <div className="mt-5 rounded-lg bg-success-soft p-4">
            <p className="text-label text-on-success">
              {created.label} — give this code to the customer:
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <code className="rounded-md bg-surface px-3 py-2 font-mono text-[18px] font-semibold tracking-wide text-ink">
                {created.code}
              </code>
              <Button
                size="sm"
                variant="secondary"
                type="button"
                onClick={() => void copyCode(created.code)}
              >
                <Copy size={16} strokeWidth={1.75} />
                Copy
              </Button>
            </div>
            <p className="mt-2 text-caption text-on-success">
              You won't see this code again — only a hash of it is stored.
            </p>
          </div>
        )}
      </form>

      <QueryGate query={query}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="mt-6 text-secondary text-grey">No codes yet.</p>
          ) : (
            <Table
              head={["Label", "Plan", "Seats", "Uses", "Status", "Expires", "Created", ""]}
            >
              {rows.map((code) => {
                const status = codeStatus(code);
                return (
                  <tr key={code.id}>
                    <Td>{code.label ?? "—"}</Td>
                    <Td>{code.plan ?? "—"}</Td>
                    <Td>{code.seatLimit ?? "—"}</Td>
                    <Td>
                      {code.useCount} / {code.maxUses}
                    </Td>
                    <Td>{status}</Td>
                    <Td className="whitespace-nowrap">
                      {code.expiresAt === null ? "—" : formatDateTime(code.expiresAt)}
                    </Td>
                    <Td className="whitespace-nowrap">{formatDateTime(code.createdAt)}</Td>
                    <Td className="text-right">
                      {status === "Active" && (
                        <button
                          type="button"
                          onClick={() => revoke.mutate(code.id)}
                          disabled={revoke.isPending}
                          className="text-link-sm text-error underline-offset-2 hover:underline disabled:opacity-50"
                        >
                          Revoke
                        </button>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </Table>
          )
        }
      </QueryGate>
    </>
  );
}
