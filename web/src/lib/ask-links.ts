import type { AskSource } from "@sharedlook/shared";

// Where a source chip under an Ask answer goes. Updates have their own page;
// tasks, expenses and messages have no detail route, so they (and projects)
// land on the project page.
export function askSourceHref(source: AskSource): string {
  if (source.kind === "update") {
    return `/projects/${source.project_id}/updates/${source.id}`;
  }
  return `/projects/${source.project_id}`;
}

const KIND_LABELS: Record<AskSource["kind"], string> = {
  project: "Project",
  task: "Task",
  update: "Update",
  expense: "Expense",
  message: "Message",
};

// The chip's text: the record's own label when the answer carried one,
// otherwise the kind of record it is.
export function askSourceLabel(source: AskSource): string {
  if (source.label !== null && source.label.trim() !== "") {
    return source.label;
  }
  return KIND_LABELS[source.kind];
}
