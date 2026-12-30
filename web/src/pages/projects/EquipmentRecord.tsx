import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useParams } from "react-router";

import { BackBar } from "@/components/layout/BackBar";
import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/use-auth";
import {
  errorText,
  useEquipment,
  useEquipmentInternal,
  useEquipmentMutations,
  type EquipmentInternalRow,
  type EquipmentRow,
  type EquipmentValues,
} from "@/hooks/use-project";

// One piece of equipment (Figma A5): the shared details on top, and an
// Internal section (cost, sell price, note) that only administrators and the
// project's managers can see — Row Level Security enforces it; this page just
// doesn't render the section for anyone else.

function centsToInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

// "" -> null, "1,234.50" or "$1234.5" -> 123450, anything else -> "invalid".
function inputToCents(value: string): number | null | "invalid" {
  const cleaned = value.trim().replace(/[$,]/g, "");
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return "invalid";
  return Math.round(Number(cleaned) * 100);
}

interface FormState {
  tag: string;
  manufacturer: string;
  model: string;
  description: string;
  serialNumber: string;
  quantity: string;
  poNumber: string;
  warrantySummary: string;
  serviceContactName: string;
  serviceContactPhone: string;
  unitCost: string;
  sellPrice: string;
  internalNote: string;
}

function initialForm(
  existing: EquipmentRow | null,
  internal: EquipmentInternalRow | null,
): FormState {
  return {
    tag: existing?.tag ?? "",
    manufacturer: existing?.manufacturer ?? "",
    model: existing?.model ?? "",
    description: existing?.description ?? "",
    serialNumber: existing?.serial_number ?? "",
    quantity: String(existing?.quantity ?? 1),
    poNumber: existing?.po_number ?? "",
    warrantySummary: existing?.warranty_summary ?? "",
    serviceContactName: existing?.service_contact_name ?? "",
    serviceContactPhone: existing?.service_contact_phone ?? "",
    unitCost: centsToInput(internal?.unit_cost_cents ?? null),
    sellPrice: centsToInput(internal?.sell_price_cents ?? null),
    internalNote: internal?.internal_note ?? "",
  };
}

export default function EquipmentRecord() {
  const navigate = useNavigate();
  const params = useParams();
  const workspaceId = params["workspaceId"] ?? "";
  const projectId = params["projectId"] ?? "";
  const equipmentId = params["equipmentId"] ?? null; // null = new
  const { memberships } = useAuth();

  const membership = memberships.find((m) => m.workspaceId === workspaceId);
  const canEdit =
    membership !== undefined &&
    (membership.role === "administrator" || membership.role === "manager");

  const equipmentQuery = useEquipment(projectId);
  const internalQuery = useEquipmentInternal(projectId, canEdit);

  if (workspaceId === "" || projectId === "") return <Navigate to="/" replace />;

  const backToList = () =>
    navigate(`/w/${workspaceId}/p/${projectId}?tab=equipment`);

  const waiting =
    equipmentQuery.isPending || (canEdit && internalQuery.isPending);
  const existing =
    equipmentId === null
      ? null
      : (equipmentQuery.data?.find((e) => e.id === equipmentId) ?? null);
  const internal =
    equipmentId === null
      ? null
      : (internalQuery.data?.get(equipmentId) ?? null);
  const missing = equipmentId !== null && !waiting && existing === null;

  if (waiting) {
    return (
      <Screen width="wide" top={<BackBar onBack={backToList} />}>
        <p className="mt-4 text-secondary text-grey">Loading…</p>
      </Screen>
    );
  }
  if (missing) {
    return (
      <Screen width="wide" top={<BackBar onBack={backToList} />}>
        <div className="mt-4">
          <Note tone="error">This equipment record doesn’t exist any more.</Note>
        </div>
      </Screen>
    );
  }

  return (
    <EquipmentForm
      key={equipmentId ?? "new"}
      workspaceId={workspaceId}
      projectId={projectId}
      equipmentId={equipmentId}
      existing={existing}
      internal={internal}
      canEdit={canEdit}
      onDone={backToList}
    />
  );
}

function EquipmentForm({
  workspaceId,
  projectId,
  equipmentId,
  existing,
  internal,
  canEdit,
  onDone,
}: {
  workspaceId: string;
  projectId: string;
  equipmentId: string | null;
  existing: EquipmentRow | null;
  internal: EquipmentInternalRow | null;
  canEdit: boolean;
  onDone: () => void;
}) {
  const toast = useToast();
  const { add, update, remove, saveInternal } = useEquipmentMutations(
    workspaceId,
    projectId,
  );
  const [form, setForm] = useState<FormState>(() =>
    initialForm(existing, internal),
  );
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const next: Partial<Record<keyof FormState, string>> = {};

    if (form.tag.trim() === "" && form.model.trim() === "") {
      next.tag = "Give it a tag or a model so people can tell it apart.";
    }
    const quantity = Number(form.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      next.quantity = "Quantity must be a whole number, 1 or more.";
    }
    const unitCostCents = inputToCents(form.unitCost);
    const sellPriceCents = inputToCents(form.sellPrice);
    if (unitCostCents === "invalid") next.unitCost = "Enter dollars, like 1234.50.";
    if (sellPriceCents === "invalid") next.sellPrice = "Enter dollars, like 1234.50.";

    setErrors(next);
    if (Object.values(next).some((v) => v !== undefined)) return;

    const values: EquipmentValues = {
      tag: form.tag.trim(),
      manufacturer: form.manufacturer.trim(),
      model: form.model.trim(),
      description: form.description.trim(),
      serialNumber: form.serialNumber.trim(),
      quantity,
      poNumber: form.poNumber.trim(),
      warrantySummary: form.warrantySummary.trim(),
      serviceContactName: form.serviceContactName.trim(),
      serviceContactPhone: form.serviceContactPhone.trim(),
    };

    try {
      let id: string;
      if (equipmentId === null) {
        id = await add.mutateAsync(values);
      } else {
        await update.mutateAsync({ id: equipmentId, values });
        id = equipmentId;
      }

      const hasInternal =
        unitCostCents !== null ||
        sellPriceCents !== null ||
        form.internalNote.trim() !== "" ||
        internal !== null;
      if (canEdit && hasInternal) {
        await saveInternal.mutateAsync({
          equipmentId: id,
          values: {
            unitCostCents: unitCostCents === "invalid" ? null : unitCostCents,
            sellPriceCents: sellPriceCents === "invalid" ? null : sellPriceCents,
            internalNote: form.internalNote.trim(),
          },
        });
      }
      onDone();
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  async function handleDelete() {
    if (equipmentId === null || existing === null) return;
    const label = existing.tag ?? existing.model ?? "this equipment";
    const sure = window.confirm(
      `Remove ${label} from the project? Checklists that covered it lose the reference.`,
    );
    if (!sure) return;
    try {
      await remove.mutateAsync(equipmentId);
      onDone();
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  const saving = add.isPending || update.isPending || saveInternal.isPending;

  return (
    <Screen
      width="wide"
      top={<BackBar onBack={onDone} />}
      footer={
        canEdit ? (
          <Button
            type="submit"
            form="equipment-form"
            className="w-full"
            disabled={saving}
          >
            {saving
              ? "Saving…"
              : equipmentId === null
                ? "Add equipment"
                : "Save changes"}
          </Button>
        ) : undefined
      }
    >
      <form id="equipment-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <p className="text-overline text-grey">Equipment</p>
        <h1 className="mt-1 text-display text-ink">
          {equipmentId === null
            ? "Add equipment"
            : (existing?.tag ?? existing?.model ?? "Equipment")}
        </h1>

        <div className="mt-6 grid grid-cols-2 gap-4">
          <Field
            label="Tag"
            placeholder="WIC-1"
            value={form.tag}
            onChange={(e) => set("tag", e.target.value)}
            error={errors.tag}
            disabled={!canEdit}
          />
          <Field
            label="Quantity"
            inputMode="numeric"
            value={form.quantity}
            onChange={(e) => set("quantity", e.target.value)}
            error={errors.quantity}
            disabled={!canEdit}
          />
        </div>
        <Field
          label="Manufacturer"
          optional
          value={form.manufacturer}
          onChange={(e) => set("manufacturer", e.target.value)}
          className="mt-4"
          disabled={!canEdit}
        />
        <div className="mt-4 grid grid-cols-2 gap-4">
          <Field
            label="Model"
            optional
            value={form.model}
            onChange={(e) => set("model", e.target.value)}
            disabled={!canEdit}
          />
          <Field
            label="Serial number"
            optional
            value={form.serialNumber}
            onChange={(e) => set("serialNumber", e.target.value)}
            disabled={!canEdit}
          />
        </div>
        <Field
          label="Description"
          optional
          value={form.description}
          onChange={(e) => set("description", e.target.value)}
          className="mt-4"
          disabled={!canEdit}
        />
        <Field
          label="PO number"
          optional
          value={form.poNumber}
          onChange={(e) => set("poNumber", e.target.value)}
          className="mt-4"
          disabled={!canEdit}
        />
        <div className="mt-4 flex flex-col gap-1.5">
          <span className="text-label text-ink">
            Warranty summary{" "}
            <span className="font-normal text-grey">
              — shown to the end user at handoff
            </span>
          </span>
          <Textarea
            rows={2}
            value={form.warrantySummary}
            onChange={(e) => set("warrantySummary", e.target.value)}
            disabled={!canEdit}
          />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4">
          <Field
            label="Service contact"
            optional
            value={form.serviceContactName}
            onChange={(e) => set("serviceContactName", e.target.value)}
            disabled={!canEdit}
          />
          <Field
            label="Service phone"
            optional
            type="tel"
            inputMode="tel"
            value={form.serviceContactPhone}
            onChange={(e) => set("serviceContactPhone", e.target.value)}
            disabled={!canEdit}
          />
        </div>

        {canEdit && (
          <section className="mt-8 rounded-xl border border-line bg-readonly p-4">
            <h2 className="text-overline text-grey">Internal</h2>
            <p className="mt-1 text-caption text-grey">
              Cost and price never leave your workspace. Only administrators
              and this project’s managers see this section.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-4">
              <Field
                label="Unit cost ($)"
                optional
                inputMode="decimal"
                placeholder="1,250.00"
                value={form.unitCost}
                onChange={(e) => set("unitCost", e.target.value)}
                error={errors.unitCost}
              />
              <Field
                label="Sell price ($)"
                optional
                inputMode="decimal"
                placeholder="1,890.00"
                value={form.sellPrice}
                onChange={(e) => set("sellPrice", e.target.value)}
                error={errors.sellPrice}
              />
            </div>
            <div className="mt-4 flex flex-col gap-1.5">
              <span className="text-label text-ink">Internal note</span>
              <Textarea
                rows={2}
                value={form.internalNote}
                onChange={(e) => set("internalNote", e.target.value)}
              />
            </div>
          </section>
        )}

        {canEdit && equipmentId !== null && existing !== null && (
          <Button
            type="button"
            variant="ghost"
            className="mt-6 w-full text-error"
            disabled={remove.isPending}
            onClick={() => void handleDelete()}
          >
            Remove from project
          </Button>
        )}
        <div className="pb-4" />
      </form>
    </Screen>
  );
}
