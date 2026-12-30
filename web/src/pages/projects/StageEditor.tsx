import { ArrowDown, ArrowUp, Camera, ListChecks, Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useParams } from "react-router";

import { BackBar } from "@/components/layout/BackBar";
import Screen from "@/components/layout/Screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { ItemCard } from "@/components/ui/item-card";
import { Note } from "@/components/ui/note";
import { SelectField } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/use-auth";
import {
  errorText,
  useChecklistEquipment,
  useChecklistItems,
  useEquipment,
  useParticipants,
  useStageMutations,
  useStages,
  type ChecklistItemRow,
} from "@/hooks/use-project";

import { STAGE_STATUS } from "./labels";

interface ItemForm {
  text: string;
  helpText: string;
  requiresPhoto: boolean;
}

// The stage editor: rename, reorder and remove the stage, edit its checklist
// items, tick the equipment the checklist covers and choose the participant.
// Everything here only works while the stage is locked — once it's released,
// the structure is the record of what was asked.
export default function StageEditor() {
  const navigate = useNavigate();
  const params = useParams();
  const workspaceId = params["workspaceId"] ?? "";
  const projectId = params["projectId"] ?? "";
  const stageId = params["stageId"] ?? "";
  const toast = useToast();
  const { memberships } = useAuth();

  const membership = memberships.find((m) => m.workspaceId === workspaceId);
  const canEdit =
    membership !== undefined &&
    (membership.role === "administrator" || membership.role === "manager");

  const stagesQuery = useStages(projectId);
  const stage = stagesQuery.data?.find((s) => s.id === stageId) ?? null;
  const checklistId = stage?.checklist?.id ?? null;

  const itemsQuery = useChecklistItems(projectId, checklistId);
  const tickedQuery = useChecklistEquipment(projectId, checklistId);
  const equipmentQuery = useEquipment(projectId);
  const participantsQuery = useParticipants(projectId);
  const mutations = useStageMutations(workspaceId, projectId);

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [itemSheet, setItemSheet] = useState<
    { mode: "add" } | { mode: "edit"; item: ChecklistItemRow } | null
  >(null);
  const [itemForm, setItemForm] = useState<ItemForm>({
    text: "",
    helpText: "",
    requiresPhoto: false,
  });
  const [itemError, setItemError] = useState("");

  if (workspaceId === "" || projectId === "" || stageId === "") {
    return <Navigate to="/" replace />;
  }

  const backToOverview = () => navigate(`/w/${workspaceId}/p/${projectId}`);

  const locked = stage?.status === "locked";
  const editable = canEdit && locked;
  const stageCount = stagesQuery.data?.length ?? 0;
  const items = itemsQuery.data ?? [];
  const ticked = new Set(tickedQuery.data ?? []);
  const equipment = equipmentQuery.data ?? [];
  const participants = participantsQuery.data ?? [];

  async function run(action: Promise<unknown>) {
    try {
      await action;
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  function openAddItem() {
    setItemForm({ text: "", helpText: "", requiresPhoto: false });
    setItemError("");
    setItemSheet({ mode: "add" });
  }

  function openEditItem(item: ChecklistItemRow) {
    setItemForm({
      text: item.text,
      helpText: item.helpText ?? "",
      requiresPhoto: item.requiresPhoto,
    });
    setItemError("");
    setItemSheet({ mode: "edit", item });
  }

  async function handleItemSubmit(e: FormEvent) {
    e.preventDefault();
    if (itemSheet === null || checklistId === null) return;
    if (itemForm.text.trim() === "") {
      setItemError("Say what needs to be checked.");
      return;
    }
    const payload = {
      text: itemForm.text.trim(),
      helpText: itemForm.helpText.trim(),
      requiresPhoto: itemForm.requiresPhoto,
    };
    try {
      if (itemSheet.mode === "add") {
        await mutations.addItem.mutateAsync({ checklistId, ...payload });
      } else {
        await mutations.updateItem.mutateAsync({
          itemId: itemSheet.item.id,
          ...payload,
        });
      }
      setItemSheet(null);
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  async function handleItemRemove() {
    if (itemSheet === null || itemSheet.mode !== "edit") return;
    try {
      await mutations.removeItem.mutateAsync(itemSheet.item.id);
      setItemSheet(null);
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  async function handleRename(e: FormEvent) {
    e.preventDefault();
    if (renameValue.trim() === "") return;
    try {
      await mutations.renameStage.mutateAsync({
        stageId,
        name: renameValue.trim(),
      });
      setRenameOpen(false);
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  async function handleRemoveStage() {
    if (stage === null) return;
    const sure = window.confirm(
      `Remove the stage "${stage.name}" and its checklist? This can't be undone.`,
    );
    if (!sure) return;
    try {
      await mutations.removeStage.mutateAsync(stageId);
      backToOverview();
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  function toggleEquipment(equipmentId: string) {
    if (checklistId === null) return;
    const next = new Set(ticked);
    if (next.has(equipmentId)) next.delete(equipmentId);
    else next.add(equipmentId);
    void run(
      mutations.setEquipment.mutateAsync({
        checklistId,
        equipmentIds: [...next],
      }),
    );
  }

  const status = stage === null ? null : (STAGE_STATUS[stage.status] ?? null);
  const itemSaving = mutations.addItem.isPending || mutations.updateItem.isPending;

  return (
    <Screen width="wide" top={<BackBar onBack={backToOverview} />}>
      {stagesQuery.isPending ? (
        <p className="mt-4 text-secondary text-grey">Loading…</p>
      ) : stage === null ? (
        <div className="mt-4">
          <Note tone="error">This stage doesn’t exist any more.</Note>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-overline text-grey">
                Stage {stage.position} of {stageCount}
              </p>
              <h1 className="mt-1 text-display text-ink">{stage.name}</h1>
            </div>
            {status !== null && (
              <Badge tone={status.tone} className="mt-1">
                {status.label}
              </Badge>
            )}
          </div>

          {!locked && (
            <div className="mt-4">
              <Note tone="warning">
                This stage has been released, so its checklist is now the
                record of what was asked — the structure can’t change any more.
              </Note>
            </div>
          )}

          {editable && (
            <div className="mt-4 flex flex-wrap gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRenameValue(stage.name);
                  setRenameOpen(true);
                }}
              >
                <Pencil strokeWidth={1.75} className="size-4" />
                Rename
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={stage.position <= 1 || mutations.moveStage.isPending}
                onClick={() =>
                  void run(
                    mutations.moveStage.mutateAsync({
                      stageId,
                      position: stage.position - 1,
                    }),
                  )
                }
              >
                <ArrowUp strokeWidth={1.75} className="size-4" />
                Move up
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={
                  stage.position >= stageCount || mutations.moveStage.isPending
                }
                onClick={() =>
                  void run(
                    mutations.moveStage.mutateAsync({
                      stageId,
                      position: stage.position + 1,
                    }),
                  )
                }
              >
                <ArrowDown strokeWidth={1.75} className="size-4" />
                Move down
              </Button>
            </div>
          )}

          <section className="mt-7">
            <h2 className="text-overline text-grey">Assigned to</h2>
            <div className="mt-3">
              <SelectField
                options={[
                  { value: "", label: "Unassigned" },
                  ...participants.map((p) => ({
                    value: p.id,
                    label:
                      p.company_name === null
                        ? p.full_name
                        : `${p.full_name} (${p.company_name})`,
                  })),
                ]}
                value={stage.checklist?.participantId ?? ""}
                disabled={!editable || checklistId === null}
                onChange={(e) => {
                  if (checklistId === null) return;
                  void run(
                    mutations.setParticipant.mutateAsync({
                      checklistId,
                      participantId: e.target.value === "" ? null : e.target.value,
                    }),
                  );
                }}
              />
              {participants.length === 0 && (
                <p className="mt-1.5 text-caption text-grey">
                  Add field participants on the People tab first.
                </p>
              )}
            </div>
          </section>

          <section className="mt-7">
            <div className="flex items-baseline justify-between">
              <h2 className="text-overline text-grey">Checklist</h2>
              <span className="text-caption text-grey">
                {items.length} item{items.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="mt-3 flex flex-col gap-2.5">
              {itemsQuery.isPending ? (
                <p className="text-secondary text-grey">Loading items…</p>
              ) : items.length === 0 ? (
                <EmptyState
                  icon={ListChecks}
                  title="No items yet"
                  hint="Each item is one check the person in the field ticks off."
                />
              ) : (
                items.map((item, i) => (
                  <ItemCard
                    key={item.id}
                    leading={
                      <span className="flex size-8 items-center justify-center rounded-full bg-segment text-caption font-semibold text-ink">
                        {i + 1}
                      </span>
                    }
                    title={<span className="text-body-lg">{item.text}</span>}
                    caption={item.helpText ?? undefined}
                    trailing={
                      item.requiresPhoto ? (
                        <Badge tone="neutral">
                          <Camera size={13} strokeWidth={1.75} className="mr-1" />
                          Photo
                        </Badge>
                      ) : undefined
                    }
                    chevron={editable}
                    onClick={editable ? () => openEditItem(item) : undefined}
                  />
                ))
              )}
              {editable && (
                <Button variant="secondary" className="w-full" onClick={openAddItem}>
                  <Plus strokeWidth={2} />
                  Add item
                </Button>
              )}
            </div>
          </section>

          <section className="mt-7">
            <h2 className="text-overline text-grey">Equipment this checklist covers</h2>
            <div className="mt-3 flex flex-col gap-2.5 pb-6">
              {equipment.length === 0 ? (
                <p className="text-secondary text-grey">
                  No equipment on the project yet — add it on the Equipment tab.
                </p>
              ) : (
                equipment.map((item) => {
                  const label = [
                    item.tag,
                    [item.manufacturer, item.model].filter(Boolean).join(" "),
                  ]
                    .filter(Boolean)
                    .join(" — ");
                  return (
                    <label
                      key={item.id}
                      className="flex items-center gap-3.5 rounded-xl border border-line bg-surface px-4 py-3.5 shadow-card"
                    >
                      <Checkbox
                        checked={ticked.has(item.id)}
                        disabled={!editable || mutations.setEquipment.isPending}
                        onCheckedChange={() => toggleEquipment(item.id)}
                      />
                      <span className="min-w-0 flex-1 text-body-lg text-ink">
                        {label === "" ? "Equipment" : label}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </section>

          {editable && (
            <Button
              type="button"
              variant="ghost"
              className="mb-4 w-full text-error"
              disabled={mutations.removeStage.isPending}
              onClick={() => void handleRemoveStage()}
            >
              Remove this stage
            </Button>
          )}

          <Sheet
            open={renameOpen}
            onClose={() => setRenameOpen(false)}
            title="Rename stage"
          >
            <form
              onSubmit={(e) => void handleRename(e)}
              noValidate
              className="flex flex-col gap-4 pb-2"
            >
              <Field
                label="Stage name"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
              />
              <Button
                type="submit"
                className="w-full"
                disabled={mutations.renameStage.isPending}
              >
                {mutations.renameStage.isPending ? "Saving…" : "Save name"}
              </Button>
            </form>
          </Sheet>

          <Sheet
            open={itemSheet !== null}
            onClose={() => setItemSheet(null)}
            title={itemSheet?.mode === "edit" ? "Edit item" : "Add item"}
          >
            <form
              onSubmit={(e) => void handleItemSubmit(e)}
              noValidate
              className="flex flex-col gap-4 pb-2"
            >
              <div className="flex flex-col gap-1.5">
                <span className="text-label text-ink">Item</span>
                <Textarea
                  rows={2}
                  value={itemForm.text}
                  onChange={(e) => {
                    setItemForm((f) => ({ ...f, text: e.target.value }));
                    setItemError("");
                  }}
                  placeholder="Dedicated 208 V circuit within 6 ft of the unit"
                />
                {itemError !== "" && (
                  <p className="text-caption text-error">{itemError}</p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-label text-ink">
                  Help text <span className="font-normal text-grey">— optional</span>
                </span>
                <Textarea
                  rows={2}
                  value={itemForm.helpText}
                  onChange={(e) =>
                    setItemForm((f) => ({ ...f, helpText: e.target.value }))
                  }
                  placeholder="Shown under the item on the checklist page"
                />
              </div>
              <label className="flex items-center gap-3.5 py-1">
                <Checkbox
                  checked={itemForm.requiresPhoto}
                  onCheckedChange={(checked) =>
                    setItemForm((f) => ({ ...f, requiresPhoto: checked === true }))
                  }
                />
                <span className="text-body-lg text-ink">Photo required</span>
              </label>
              <Button type="submit" className="w-full" disabled={itemSaving}>
                {itemSaving
                  ? "Saving…"
                  : itemSheet?.mode === "edit"
                    ? "Save item"
                    : "Add item"}
              </Button>
              {itemSheet?.mode === "edit" && (
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full text-error"
                  disabled={mutations.removeItem.isPending}
                  onClick={() => void handleItemRemove()}
                >
                  Remove item
                </Button>
              )}
            </form>
          </Sheet>
        </>
      )}
    </Screen>
  );
}
