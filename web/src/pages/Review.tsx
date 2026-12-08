import { CheckCheck, ChevronRight, TriangleAlert } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useReviewList } from "@/hooks/use-review";
import { useTeam } from "@/hooks/use-team";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

// Captures the AI has organized, waiting for a decision. Owner and office
// only — crew never reach this route.
export default function Review() {
  const { membership } = useAuth();
  const listQuery = useReviewList();
  const teamQuery = useTeam(membership?.organizationId);

  const names = new Map(
    (teamQuery.data ?? []).map((member) => [
      member.userId,
      member.fullName ?? member.email ?? "Teammate",
    ]),
  );

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-5">
        <h1 className="text-2xl font-bold text-foreground">Review</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          What the crew sent, organized and waiting for your OK.
        </p>
      </header>

      {listQuery.isPending && (
        <div className="rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Loading…
        </div>
      )}

      {listQuery.isError && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
          <p className="text-sm text-muted-foreground">
            Couldn't load the review list — check your connection and try
            again.
          </p>
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-5"
            onClick={() => void listQuery.refetch()}
          >
            Try again
          </Button>
        </div>
      )}

      {listQuery.data !== undefined && listQuery.data.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed bg-card p-10 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCheck className="size-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-medium text-foreground">All caught up</p>
          <p className="text-sm text-muted-foreground">
            New updates land here once they've been organized.
          </p>
        </div>
      )}

      {listQuery.data !== undefined && listQuery.data.length > 0 && (
        <ol className="space-y-3">
          {listQuery.data.map((item) => (
            <li key={item.captureId}>
              <Link
                to={`/review/${item.captureId}`}
                className={cn(
                  "flex items-center gap-3 rounded-2xl border bg-card p-4",
                  "hover:bg-secondary/50",
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate font-semibold text-foreground">
                    {item.attention !== null && (
                      <TriangleAlert
                        className="size-4 shrink-0 text-red-600"
                        aria-label="Heads-up"
                      />
                    )}
                    {item.projectName}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {item.authorId === null
                      ? "Teammate"
                      : (names.get(item.authorId) ?? "Teammate")}
                    {" · "}
                    {formatDateTime(item.sentAt)}
                    {" · "}
                    {item.audience === "client" ? "Client update" : "Internal"}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground">
                  {item.pendingCount === 0
                    ? "Nothing to approve"
                    : `${item.pendingCount} to review`}
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
