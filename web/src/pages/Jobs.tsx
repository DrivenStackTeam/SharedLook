import { Briefcase, ChevronRight, Plus } from "lucide-react";
import { Link, useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/hooks/use-auth";
import { canEditJobs, useJobs, type JobListItem } from "@/hooks/use-jobs";
import { formatDate } from "@/lib/format";
import { countUnseenTasks } from "@/lib/seen-tasks";

function taskCount(job: JobListItem) {
  if (job.tasksTotal === 0) return null;
  return `${String(job.tasksDone)} of ${String(job.tasksTotal)}`;
}

// Crew read: how much of their own work is still open. RLS hands crew only
// the tasks assigned to them, so the totals are already theirs.
function openTaskLabel(job: JobListItem) {
  const open = job.tasksTotal - job.tasksDone;
  if (open === 0) return "Nothing open for you";
  return open === 1 ? "1 open task" : `${String(open)} open tasks`;
}

// Marks jobs with a client message nobody has opened yet. Opening the job
// clears it.
function UnreadDot({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span
      className="inline-block size-2 shrink-0 rounded-full bg-primary"
      role="status"
      aria-label="New message from client"
    />
  );
}

// Crew only: tasks assigned since they last opened the project. Opening it
// clears the badge (JobDetail stores what was seen).
function NewTasksBadge({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold tracking-wide text-primary-foreground uppercase"
      role="status"
      aria-label="New tasks assigned to you"
    >
      New
    </span>
  );
}

// Owner and office only: open tasks nobody is assigned to. Crew can't see
// unassigned work at all, so this is the nudge to hand it out.
function UnassignedChip({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-400">
      {count} unassigned
    </span>
  );
}

export default function Jobs() {
  const { user, membership } = useAuth();
  const navigate = useNavigate();
  const canEdit = canEditJobs(membership?.role);
  const jobsQuery = useJobs(membership?.organizationId);
  const jobs = jobsQuery.data ?? [];

  // Crew: badge projects with tasks assigned since their last visit.
  const userId = user?.id;
  function hasNewTasks(job: JobListItem): boolean {
    if (canEdit || userId === undefined) return false;
    return countUnseenTasks(userId, job.id, job.taskIds) > 0;
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Projects</h1>
          <p className="text-sm text-muted-foreground">
            {canEdit
              ? "Every project your company is running."
              : "The projects with work assigned to you."}
          </p>
        </div>
        {canEdit && jobs.length > 0 && (
          <Button asChild className="min-h-11 gap-1.5 rounded-full px-4">
            <Link to="/projects/new">
              <Plus className="size-4" />
              New project
            </Link>
          </Button>
        )}
      </header>

      {jobsQuery.isPending ? (
        <div className="rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Loading projects…
        </div>
      ) : jobsQuery.isError ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
          <p className="text-sm text-muted-foreground">
            Couldn't load your projects — check your connection and try again.
          </p>
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-5"
            onClick={() => void jobsQuery.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : jobs.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
          <Briefcase className="size-8 text-muted-foreground" />
          <p className="font-semibold text-foreground">No projects yet</p>
          <p className="text-sm text-muted-foreground">
            {canEdit
              ? "Create your first project to start sending updates from the field."
              : "You'll see a project here as soon as work is assigned to you."}
          </p>
          {canEdit && (
            <Button
              asChild
              size="lg"
              className="h-13 gap-1.5 rounded-full px-6 text-base font-semibold"
            >
              <Link to="/projects/new">
                <Plus className="size-5" />
                New project
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop: table, as in the office layout. */}
          <div className="hidden overflow-x-auto rounded-2xl border bg-card md:block">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs tracking-wide text-muted-foreground uppercase">
                  <th className="px-4 py-3 font-semibold">Project</th>
                  <th className="px-4 py-3 font-semibold">Client</th>
                  <th className="px-4 py-3 font-semibold">Target date</th>
                  <th className="px-4 py-3 font-semibold">Tasks</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr
                    key={job.id}
                    onClick={() => void navigate(`/projects/${job.id}`)}
                    className="cursor-pointer border-b last:border-0 hover:bg-secondary/50"
                  >
                    <td className="px-4 py-3 font-medium text-foreground">
                      <span className="flex items-center gap-2">
                        {job.name}
                        <UnreadDot show={job.hasUnreadMessages} />
                        <NewTasksBadge show={hasNewTasks(job)} />
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {job.clientName}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                      {job.targetDate !== null ? formatDate(job.targetDate) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      {!canEdit ? (
                        <span className="text-xs whitespace-nowrap text-muted-foreground">
                          {openTaskLabel(job)}
                        </span>
                      ) : job.tasksTotal === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          No tasks yet
                        </span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Progress
                            value={(job.tasksDone / job.tasksTotal) * 100}
                            className="h-1.5 w-24"
                          />
                          <span className="text-xs tabular-nums whitespace-nowrap text-muted-foreground">
                            {taskCount(job)}
                          </span>
                          <UnassignedChip count={job.tasksUnassigned} />
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: tappable cards. */}
          <ul className="space-y-3 md:hidden">
            {jobs.map((job) => (
              <li key={job.id}>
                <Link
                  to={`/projects/${job.id}`}
                  className="flex min-h-12 items-center gap-3 rounded-2xl border bg-card p-4 active:bg-secondary"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-base font-semibold text-foreground">
                      <span className="truncate">{job.name}</span>
                      <UnreadDot show={job.hasUnreadMessages} />
                      <NewTasksBadge show={hasNewTasks(job)} />
                    </p>
                    {job.clientName !== null && (
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">
                        {job.clientName}
                      </p>
                    )}
                    <p className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        {job.targetDate !== null &&
                          `Target: ${formatDate(job.targetDate)} · `}
                        {!canEdit
                          ? openTaskLabel(job)
                          : taskCount(job) !== null
                            ? `${String(taskCount(job))} tasks done`
                            : "No tasks yet"}
                      </span>
                      {canEdit && <UnassignedChip count={job.tasksUnassigned} />}
                    </p>
                  </div>
                  <ChevronRight className="size-5 shrink-0 text-muted-foreground/50" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
