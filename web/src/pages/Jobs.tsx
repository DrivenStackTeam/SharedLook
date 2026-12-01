import { Briefcase, Plus } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";

export default function Jobs() {
  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-5">
        <h1 className="text-2xl font-bold text-foreground">Jobs</h1>
        <p className="text-sm text-muted-foreground">
          Every job your company is running.
        </p>
      </header>
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
        <Briefcase className="size-8 text-muted-foreground" />
        <p className="font-semibold text-foreground">No jobs yet</p>
        <p className="text-sm text-muted-foreground">
          Create your first job to start sending updates from the field.
        </p>
        <Button
          asChild
          size="lg"
          className="h-13 gap-1.5 rounded-full px-6 text-base font-semibold"
        >
          <Link to="/jobs/new">
            <Plus className="size-5" />
            New job
          </Link>
        </Button>
      </div>
    </div>
  );
}
