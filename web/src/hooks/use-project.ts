import type { Database, Json } from "@sharedlook/shared";
import { useMutation, useQuery } from "@tanstack/react-query";

import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";
import { projectsKey } from "@/hooks/use-projects";

// Everything the project page reads and changes. Queries live under the key
// ["project", projectId, <section>], so one invalidation after any mutation
// refreshes the page (the timeline moves on almost every change).

export type ProjectRow = Database["public"]["Tables"]["projects"]["Row"];
export type EquipmentRow = Database["public"]["Tables"]["equipment"]["Row"];
export type EquipmentInternalRow =
  Database["public"]["Tables"]["equipment_internal"]["Row"];
export type ParticipantRow = Database["public"]["Tables"]["participants"]["Row"];

export function projectKey(projectId: string) {
  return ["project", projectId] as const;
}

export function invalidateProject(workspaceId: string, projectId: string) {
  void queryClient.invalidateQueries({ queryKey: projectKey(projectId) });
  void queryClient.invalidateQueries({ queryKey: projectsKey(workspaceId) });
}

// A message fit for a toast, whatever shape the failure has.
export function errorText(error: unknown): string {
  if (error instanceof Error && error.message !== "") return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return "Something went wrong. Try again.";
}

// ---------------------------------------------------------------------------
// Queries

export function useProject(projectId: string) {
  return useQuery({
    queryKey: [...projectKey(projectId), "row"],
    queryFn: async (): Promise<ProjectRow | null> => {
      const { data, error } = await supabase
        .from("projects")
        .select("*")
        .eq("id", projectId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export interface StageSummary {
  id: string;
  name: string;
  kind: string;
  status: string;
  position: number;
  checklist: {
    id: string;
    title: string;
    participantId: string | null;
    itemCount: number;
    doneCount: number;
  } | null;
}

export function useStages(projectId: string) {
  return useQuery({
    queryKey: [...projectKey(projectId), "stages"],
    queryFn: async (): Promise<StageSummary[]> => {
      const { data, error } = await supabase
        .from("stages")
        .select(
          "id, name, kind, status, position, checklists(id, title, participant_id, checklist_items(result))",
        )
        .eq("project_id", projectId)
        .order("position");
      if (error) throw error;
      return (data ?? []).map((row) => {
        const checklist = row.checklists[0] ?? null;
        return {
          id: row.id,
          name: row.name,
          kind: row.kind,
          status: row.status,
          position: row.position,
          checklist:
            checklist === null
              ? null
              : {
                  id: checklist.id,
                  title: checklist.title,
                  participantId: checklist.participant_id,
                  itemCount: checklist.checklist_items.length,
                  doneCount: checklist.checklist_items.filter(
                    (i) => i.result === "done",
                  ).length,
                },
        };
      });
    },
  });
}

export interface ChecklistItemRow {
  id: string;
  position: number;
  text: string;
  helpText: string | null;
  requiresPhoto: boolean;
  equipmentId: string | null;
}

export function useChecklistItems(projectId: string, checklistId: string | null) {
  return useQuery({
    queryKey: [...projectKey(projectId), "items", checklistId],
    enabled: checklistId !== null,
    queryFn: async (): Promise<ChecklistItemRow[]> => {
      if (checklistId === null) return [];
      const { data, error } = await supabase
        .from("checklist_items")
        .select("id, position, text, help_text, requires_photo, equipment_id")
        .eq("checklist_id", checklistId)
        .order("position");
      if (error) throw error;
      return (data ?? []).map((i) => ({
        id: i.id,
        position: i.position,
        text: i.text,
        helpText: i.help_text,
        requiresPhoto: i.requires_photo,
        equipmentId: i.equipment_id,
      }));
    },
  });
}

export function useChecklistEquipment(projectId: string, checklistId: string | null) {
  return useQuery({
    queryKey: [...projectKey(projectId), "checklist-equipment", checklistId],
    enabled: checklistId !== null,
    queryFn: async (): Promise<string[]> => {
      if (checklistId === null) return [];
      const { data, error } = await supabase
        .from("checklist_equipment")
        .select("equipment_id")
        .eq("checklist_id", checklistId);
      if (error) throw error;
      return (data ?? []).map((r) => r.equipment_id);
    },
  });
}

export function useEquipment(projectId: string) {
  return useQuery({
    queryKey: [...projectKey(projectId), "equipment"],
    queryFn: async (): Promise<EquipmentRow[]> => {
      const { data, error } = await supabase
        .from("equipment")
        .select("*")
        .eq("project_id", projectId)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

// Internal figures for the whole project. RLS returns nothing for people who
// may not see them, so an empty result doubles as "not yours to see".
export function useEquipmentInternal(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...projectKey(projectId), "equipment-internal"],
    enabled,
    queryFn: async (): Promise<Map<string, EquipmentInternalRow>> => {
      const { data, error } = await supabase
        .from("equipment_internal")
        .select("*, equipment!inner(project_id)")
        .eq("equipment.project_id", projectId);
      if (error) throw error;
      return new Map((data ?? []).map((row) => [row.equipment_id, row]));
    },
  });
}

export function useParticipants(projectId: string) {
  return useQuery({
    queryKey: [...projectKey(projectId), "participants"],
    queryFn: async (): Promise<ParticipantRow[]> => {
      const { data, error } = await supabase
        .from("participants")
        .select("*")
        .eq("project_id", projectId)
        .is("removed_at", null)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export interface StaffMember {
  userId: string;
  role: string;
  name: string;
  assigned: boolean;
}

export function useStaff(workspaceId: string, projectId: string) {
  return useQuery({
    queryKey: [...projectKey(projectId), "staff"],
    queryFn: async (): Promise<StaffMember[]> => {
      const [mems, assignments] = await Promise.all([
        supabase
          .from("memberships")
          .select("user_id, role")
          .eq("workspace_id", workspaceId),
        supabase
          .from("project_assignments")
          .select("user_id")
          .eq("project_id", projectId),
      ]);
      if (mems.error) throw mems.error;
      if (assignments.error) throw assignments.error;

      const memberRows = mems.data ?? [];
      const assignedIds = new Set((assignments.data ?? []).map((a) => a.user_id));
      const ids = memberRows.map((m) => m.user_id);
      const profiles = await supabase
        .from("profiles")
        .select("user_id, full_name")
        .in("user_id", ids);
      if (profiles.error) throw profiles.error;
      const names = new Map(
        (profiles.data ?? []).map((p) => [p.user_id, p.full_name]),
      );

      return memberRows
        .map((m) => ({
          userId: m.user_id,
          role: m.role,
          name: names.get(m.user_id) ?? "A teammate",
          assigned: assignedIds.has(m.user_id),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  });
}

export interface TimelineRow {
  id: string;
  type: string;
  summary: string;
  actorName: string | null;
  createdAt: string;
}

export function useTimeline(projectId: string) {
  return useQuery({
    queryKey: [...projectKey(projectId), "timeline"],
    queryFn: async (): Promise<TimelineRow[]> => {
      const { data, error } = await supabase
        .from("timeline_events")
        .select("id, type, summary, actor_name, created_at")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []).map((e) => ({
        id: e.id,
        type: e.type,
        summary: e.summary,
        actorName: e.actor_name,
        createdAt: e.created_at,
      }));
    },
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: ["checklist-templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("checklist_templates")
        .select("id, name, stage_kind, description, workspace_id")
        .is("archived_at", null)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
}

// ---------------------------------------------------------------------------
// Mutations. Each one invalidates the whole project (the timeline changes on
// almost every write). Errors bubble to the caller for a toast.

function useProjectMutation<TArgs, TResult = void>(
  workspaceId: string,
  projectId: string,
  fn: (args: TArgs) => Promise<TResult>,
) {
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      invalidateProject(workspaceId, projectId);
    },
  });
}

export interface EquipmentValues {
  tag: string;
  manufacturer: string;
  model: string;
  description: string;
  serialNumber: string;
  quantity: number;
  poNumber: string;
  warrantySummary: string;
  serviceContactName: string;
  serviceContactPhone: string;
}

function equipmentColumns(values: EquipmentValues) {
  return {
    tag: values.tag || null,
    manufacturer: values.manufacturer || null,
    model: values.model || null,
    description: values.description || null,
    serial_number: values.serialNumber || null,
    quantity: values.quantity,
    po_number: values.poNumber || null,
    warranty_summary: values.warrantySummary || null,
    service_contact_name: values.serviceContactName || null,
    service_contact_phone: values.serviceContactPhone || null,
  };
}

export interface InternalValues {
  unitCostCents: number | null;
  sellPriceCents: number | null;
  internalNote: string;
}

export function useEquipmentMutations(workspaceId: string, projectId: string) {
  const add = useProjectMutation(
    workspaceId,
    projectId,
    async (values: EquipmentValues): Promise<string> => {
      const { data, error } = await supabase
        .from("equipment")
        .insert({
          project_id: projectId,
          workspace_id: workspaceId,
          ...equipmentColumns(values),
        })
        .select("id")
        .single();
      if (error) throw error;
      return data.id;
    },
  );

  const update = useProjectMutation(
    workspaceId,
    projectId,
    async (args: { id: string; values: EquipmentValues }) => {
      const { error } = await supabase
        .from("equipment")
        .update(equipmentColumns(args.values))
        .eq("id", args.id);
      if (error) throw error;
    },
  );

  const remove = useProjectMutation(
    workspaceId,
    projectId,
    async (id: string) => {
      const { error } = await supabase.from("equipment").delete().eq("id", id);
      if (error) throw error;
    },
  );

  const saveInternal = useProjectMutation(
    workspaceId,
    projectId,
    async (args: { equipmentId: string; values: InternalValues }) => {
      const { error } = await supabase.from("equipment_internal").upsert({
        equipment_id: args.equipmentId,
        workspace_id: workspaceId,
        unit_cost_cents: args.values.unitCostCents,
        sell_price_cents: args.values.sellPriceCents,
        internal_note: args.values.internalNote || null,
      });
      if (error) throw error;
    },
  );

  const importRows = useProjectMutation(
    workspaceId,
    projectId,
    async (rows: Json[]): Promise<{ count: number }> => {
      const { data, error } = await supabase.rpc("import_equipment", {
        p_project: projectId,
        p_rows: rows,
      });
      if (error) throw error;
      return data as { count: number };
    },
  );

  return { add, update, remove, saveInternal, importRows };
}

export interface ParticipantValues {
  type: string;
  fullName: string;
  companyName: string;
  phone: string;
  email: string;
  preferredChannel: string;
}

function participantColumns(values: ParticipantValues) {
  return {
    type: values.type,
    full_name: values.fullName,
    company_name: values.companyName || null,
    phone: values.phone || null,
    email: values.email ? values.email.toLowerCase() : null,
    preferred_channel: values.preferredChannel,
  };
}

export function usePeopleMutations(workspaceId: string, projectId: string) {
  const addParticipant = useProjectMutation(
    workspaceId,
    projectId,
    async (values: ParticipantValues) => {
      const { error } = await supabase.from("participants").insert({
        project_id: projectId,
        workspace_id: workspaceId,
        ...participantColumns(values),
      });
      if (error) throw error;
    },
  );

  const updateParticipant = useProjectMutation(
    workspaceId,
    projectId,
    async (args: { id: string; values: ParticipantValues }) => {
      const { error } = await supabase
        .from("participants")
        .update(participantColumns(args.values))
        .eq("id", args.id);
      if (error) throw error;
    },
  );

  // Soft remove: the row stays (links and photos will point at it later);
  // a database trigger unassigns them from locked checklists.
  const removeParticipant = useProjectMutation(
    workspaceId,
    projectId,
    async (id: string) => {
      const { error } = await supabase
        .from("participants")
        .update({ removed_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
  );

  const assignStaff = useProjectMutation(
    workspaceId,
    projectId,
    async (args: { userId: string; assignedBy: string }) => {
      const { error } = await supabase.from("project_assignments").insert({
        project_id: projectId,
        workspace_id: workspaceId,
        user_id: args.userId,
        assigned_by: args.assignedBy,
      });
      if (error) throw error;
    },
  );

  const unassignStaff = useProjectMutation(
    workspaceId,
    projectId,
    async (userId: string) => {
      const { error } = await supabase
        .from("project_assignments")
        .delete()
        .eq("project_id", projectId)
        .eq("user_id", userId);
      if (error) throw error;
    },
  );

  return {
    addParticipant,
    updateParticipant,
    removeParticipant,
    assignStaff,
    unassignStaff,
  };
}

export function useStageMutations(workspaceId: string, projectId: string) {
  const addStage = useProjectMutation(
    workspaceId,
    projectId,
    async (templateId: string): Promise<string> => {
      const { data, error } = await supabase.rpc("add_stage", {
        p_project: projectId,
        p_template: templateId,
      });
      if (error) throw error;
      return data;
    },
  );

  const renameStage = useProjectMutation(
    workspaceId,
    projectId,
    async (args: { stageId: string; name: string }) => {
      const { error } = await supabase.rpc("rename_stage", {
        p_stage: args.stageId,
        p_name: args.name,
      });
      if (error) throw error;
    },
  );

  const moveStage = useProjectMutation(
    workspaceId,
    projectId,
    async (args: { stageId: string; position: number }) => {
      const { error } = await supabase.rpc("move_stage", {
        p_stage: args.stageId,
        p_position: args.position,
      });
      if (error) throw error;
    },
  );

  const removeStage = useProjectMutation(
    workspaceId,
    projectId,
    async (stageId: string) => {
      const { error } = await supabase.rpc("remove_stage", { p_stage: stageId });
      if (error) throw error;
    },
  );

  const addItem = useProjectMutation(
    workspaceId,
    projectId,
    async (args: {
      checklistId: string;
      text: string;
      helpText: string;
      requiresPhoto: boolean;
    }) => {
      const { error } = await supabase.rpc("add_checklist_item", {
        p_checklist: args.checklistId,
        p_text: args.text,
        p_help_text: args.helpText || undefined,
        p_requires_photo: args.requiresPhoto,
      });
      if (error) throw error;
    },
  );

  const updateItem = useProjectMutation(
    workspaceId,
    projectId,
    async (args: {
      itemId: string;
      text: string;
      helpText: string;
      requiresPhoto: boolean;
    }) => {
      const { error } = await supabase.rpc("update_checklist_item", {
        p_item: args.itemId,
        p_text: args.text,
        p_help_text: args.helpText || undefined,
        p_requires_photo: args.requiresPhoto,
      });
      if (error) throw error;
    },
  );

  const removeItem = useProjectMutation(
    workspaceId,
    projectId,
    async (itemId: string) => {
      const { error } = await supabase.rpc("remove_checklist_item", {
        p_item: itemId,
      });
      if (error) throw error;
    },
  );

  const setParticipant = useProjectMutation(
    workspaceId,
    projectId,
    async (args: { checklistId: string; participantId: string | null }) => {
      const { error } = await supabase.rpc("set_checklist_participant", {
        p_checklist: args.checklistId,
        // SQL null clears the assignment; the generated type doesn't model it.
        p_participant: args.participantId as string,
      });
      if (error) throw error;
    },
  );

  const setEquipment = useProjectMutation(
    workspaceId,
    projectId,
    async (args: { checklistId: string; equipmentIds: string[] }) => {
      const { error } = await supabase.rpc("set_checklist_equipment", {
        p_checklist: args.checklistId,
        p_equipment: args.equipmentIds,
      });
      if (error) throw error;
    },
  );

  return {
    addStage,
    renameStage,
    moveStage,
    removeStage,
    addItem,
    updateItem,
    removeItem,
    setParticipant,
    setEquipment,
  };
}
