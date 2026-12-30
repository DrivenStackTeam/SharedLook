import { Layers, Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ItemCard } from "@/components/ui/item-card";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  errorText,
  useParticipants,
  useStageMutations,
  useStages,
  useTemplates,
} from "@/hooks/use-project";

import { STAGE_STATUS } from "./labels";

// The stage chain in order: status, who it's assigned to and progress.
// "Add stage" copies one of the templates into a new locked stage.
export default function OverviewTab({
  workspaceId,
  projectId,
  canEdit,
}: {
  workspaceId: string;
  projectId: string;
  canEdit: boolean;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const stagesQuery = useStages(projectId);
  const participantsQuery = useParticipants(projectId);
  const templatesQuery = useTemplates();
  const { addStage } = useStageMutations(workspaceId, projectId);
  const [pickerOpen, setPickerOpen] = useState(false);

  const stages = stagesQuery.data ?? [];
  const participantName = (id: string | null) =>
    participantsQuery.data?.find((p) => p.id === id)?.full_name ?? null;

  async function handlePick(templateId: string) {
    setPickerOpen(false);
    try {
      await addStage.mutateAsync(templateId);
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  const addButton = canEdit ? (
    <Button
      variant="secondary"
      className="w-full"
      disabled={addStage.isPending}
      onClick={() => setPickerOpen(true)}
    >
      <Plus strokeWidth={2} />
      {addStage.isPending ? "Adding stage…" : "Add stage"}
    </Button>
  ) : null;

  return (
    <div className="flex flex-col gap-3">
      {stagesQuery.isPending ? (
        <p className="text-secondary text-grey">Loading stages…</p>
      ) : stages.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No stages yet"
          hint={
            canEdit
              ? "Build the chain from the templates: site readiness, install, startup, handoff."
              : "The stage chain shows up here once it's built."
          }
          action={addButton}
        />
      ) : (
        <>
          {stages.map((stage) => {
            const status = STAGE_STATUS[stage.status] ?? {
              label: stage.status,
              tone: "neutral" as BadgeTone,
            };
            const assignee = participantName(stage.checklist?.participantId ?? null);
            const caption = [
              assignee !== null ? `Assigned to ${assignee}` : "Unassigned",
              stage.checklist !== null
                ? `${String(stage.checklist.doneCount)} of ${String(stage.checklist.itemCount)} items`
                : "No checklist",
            ].join(" · ");
            return (
              <ItemCard
                key={stage.id}
                leading={
                  <span className="flex size-10 items-center justify-center rounded-full bg-segment text-label text-ink">
                    {stage.position}
                  </span>
                }
                title={stage.name}
                caption={caption}
                trailing={<Badge tone={status.tone}>{status.label}</Badge>}
                chevron
                onClick={() =>
                  navigate(`/w/${workspaceId}/p/${projectId}/stages/${stage.id}`)
                }
              />
            );
          })}
          {addButton}
        </>
      )}

      <Sheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Add a stage"
      >
        <p className="text-secondary text-grey">
          Start from a template, then edit the copy — the template itself never
          changes.
        </p>
        <div className="mt-4 flex flex-col gap-3 pb-2">
          {(templatesQuery.data ?? []).map((tpl) => (
            <ItemCard
              key={tpl.id}
              title={tpl.name}
              caption={tpl.description ?? undefined}
              chevron
              onClick={() => void handlePick(tpl.id)}
            />
          ))}
        </div>
      </Sheet>
    </div>
  );
}
