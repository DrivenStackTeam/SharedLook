import type { BadgeTone } from "@/components/ui/badge";

// Shared wording for the project screens, outside the component files so
// fast refresh keeps working.

export const STAGE_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  locked: { label: "Locked", tone: "neutral" },
  open: { label: "Open", tone: "warning" },
  in_review: { label: "In review", tone: "warning" },
  blocked: { label: "Blocked", tone: "error" },
  complete: { label: "Complete", tone: "success" },
};

export const PARTICIPANT_TYPES = [
  { value: "gc", label: "General contractor" },
  { value: "installer", label: "Installer" },
  { value: "service_contractor", label: "Service contractor" },
  { value: "end_user", label: "End user" },
  { value: "other", label: "Other" },
] as const;

export function participantTypeLabel(type: string): string {
  return PARTICIPANT_TYPES.find((t) => t.value === type)?.label ?? type;
}
