import { ArrowLeft } from "lucide-react";
import { Link } from "react-router";

export default function JobNew() {
  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-5">
        <Link
          to="/jobs"
          className="-ml-1 flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground"
        >
          <ArrowLeft className="size-5" />
          Jobs
        </Link>
        <h1 className="text-2xl font-bold text-foreground">New job</h1>
      </header>
      <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
        Creating a job is the next task — coming next.
      </div>
    </div>
  );
}
