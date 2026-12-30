import { History } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { useTimeline } from "@/hooks/use-project";
import { formatDateTime } from "@/lib/format";

// The project timeline, newest first. Summaries come from the database as
// fixed names-only templates, so this is a plain list.
export default function TimelineTab({ projectId }: { projectId: string }) {
  const timelineQuery = useTimeline(projectId);
  const events = timelineQuery.data ?? [];

  if (timelineQuery.isPending) {
    return <p className="text-secondary text-grey">Loading timeline…</p>;
  }
  if (events.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="Nothing has happened yet"
        hint="Every change to this project lands here, named and dated."
      />
    );
  }

  return (
    <ol className="flex flex-col">
      {events.map((event, i) => (
        <li
          key={event.id}
          className="relative flex gap-3.5 pb-6 last:pb-0"
        >
          <span className="relative flex w-3 shrink-0 justify-center">
            {i < events.length - 1 && (
              <span className="absolute top-4 bottom-0 w-px bg-line" />
            )}
            <span className="mt-[7px] size-2 shrink-0 rounded-full bg-control-off" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-body-lg text-ink">{event.summary}</p>
            <p className="mt-0.5 text-caption text-grey">
              {formatDateTime(event.createdAt)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
