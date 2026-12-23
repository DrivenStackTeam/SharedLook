import { BUSINESS_ACTIVITIES, type PlatformWorkspaceDetail } from "@sharedlook/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { PageTitle, QueryGate, StatusBadge } from "./shared";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-6 border-t border-line py-3 first:border-t-0">
      <dt className="w-44 shrink-0 text-secondary text-grey">{label}</dt>
      <dd className="min-w-0 text-secondary text-body">{children}</dd>
    </div>
  );
}

function activityLabels(values: string[], other: string | null): string {
  if (values.length === 0) return "—";
  const labels = values.map(
    (value) =>
      BUSINESS_ACTIVITIES.find((a) => a.value === value)?.label ?? value,
  );
  return labels.join(", ") + (other !== null && other !== "" ? ` (${other})` : "");
}

export default function PlatformWorkspaceDetail() {
  const params = useParams();
  const id = params["id"] ?? "";
  const queryClient = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["platform", "workspace", id],
    queryFn: () => apiGet<PlatformWorkspaceDetail>(`/platform/workspaces/${id}`),
  });

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["platform"] });
  }

  const suspend = useMutation({
    mutationFn: () =>
      apiPost(`/platform/workspaces/${id}/suspend`, { reason: reason.trim() }),
    onSuccess: async () => {
      setReason("");
      setActionError(null);
      toast.show("Workspace suspended.");
      await refresh();
    },
    onError: (error) => {
      setActionError(
        error instanceof ApiError ? error.message : "Something went wrong — please try again.",
      );
    },
  });

  const reactivate = useMutation({
    mutationFn: () => apiPost(`/platform/workspaces/${id}/reactivate`, {}),
    onSuccess: async () => {
      setActionError(null);
      toast.show("Workspace reactivated.");
      await refresh();
    },
    onError: (error) => {
      setActionError(
        error instanceof ApiError ? error.message : "Something went wrong — please try again.",
      );
    },
  });

  return (
    <>
      <Link
        to="/platform/workspaces"
        className="mb-4 inline-flex items-center gap-1.5 text-link-sm text-deep-green"
      >
        <ArrowLeft size={16} strokeWidth={1.75} />
        All workspaces
      </Link>

      <QueryGate query={query}>
        {(w) => (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <PageTitle>{w.name}</PageTitle>
              <StatusBadge status={w.status} />
            </div>

            <dl className="mt-5 rounded-xl border border-line bg-surface px-5 py-2 shadow-card">
              <Row label="State">{w.state ?? "—"}</Row>
              <Row label="Plan">{w.plan ?? "—"}</Row>
              <Row label="Seat limit">{w.seatLimit ?? "—"}</Row>
              <Row label="SMS monthly limit">{w.smsMonthlyLimit ?? "—"}</Row>
              <Row label="Members">{w.memberCount}</Row>
              <Row label="Owner">{w.ownerEmail ?? "—"}</Row>
              <Row label="Business activities">
                {activityLabels(w.businessActivities, w.businessActivitiesOther)}
              </Row>
              <Row label="Created">{formatDateTime(w.createdAt)}</Row>
              <Row label="Activated">
                {w.activatedAt === null ? "—" : formatDateTime(w.activatedAt)}
              </Row>
              <Row label="Suspended">
                {w.suspendedAt === null ? "—" : formatDateTime(w.suspendedAt)}
              </Row>
              <Row label="Status reason">{w.statusReason ?? "—"}</Row>
            </dl>

            <div className="mt-6 rounded-xl border border-line bg-surface p-5 shadow-card">
              {w.status === "suspended" ? (
                <>
                  <h2 className="text-headline text-ink">Reactivate</h2>
                  <p className="mt-1 text-secondary text-grey">
                    Members get their access back right away.
                  </p>
                  <Button
                    size="sm"
                    className="mt-4"
                    disabled={reactivate.isPending}
                    onClick={() => reactivate.mutate()}
                  >
                    {reactivate.isPending ? "Reactivating…" : "Reactivate workspace"}
                  </Button>
                </>
              ) : (
                <>
                  <h2 className="text-headline text-ink">Suspend</h2>
                  <p className="mt-1 text-secondary text-grey">
                    Members keep their sign-in but lose access to the workspace
                    until it's reactivated. A reason is required and lands in
                    the audit log.
                  </p>
                  <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder="Reason for suspending"
                    rows={2}
                    className="mt-4 w-full max-w-xl rounded-lg border border-field bg-surface px-3 py-2 text-secondary text-ink outline-none placeholder:text-placeholder focus:border-deep-green focus:shadow-focus-ring"
                  />
                  <Button
                    size="sm"
                    variant="destructive"
                    className="mt-3"
                    disabled={suspend.isPending || reason.trim() === ""}
                    onClick={() => suspend.mutate()}
                  >
                    {suspend.isPending ? "Suspending…" : "Suspend workspace"}
                  </Button>
                </>
              )}
              {actionError !== null && (
                <p className="mt-3 text-caption text-error">{actionError}</p>
              )}
            </div>
          </>
        )}
      </QueryGate>
    </>
  );
}
