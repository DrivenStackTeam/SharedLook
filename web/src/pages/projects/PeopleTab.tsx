import { US_PHONE, normalizeUsPhone } from "@sharedlook/shared";
import { Plus, UserRound, Users, X } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { ItemCard } from "@/components/ui/item-card";
import { SelectField } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/use-auth";
import {
  errorText,
  usePeopleMutations,
  useParticipants,
  useStaff,
  type ParticipantRow,
  type ParticipantValues,
} from "@/hooks/use-project";

import { PARTICIPANT_TYPES, participantTypeLabel } from "./labels";

const CHANNELS = [
  { value: "sms", label: "Text message" },
  { value: "email", label: "Email" },
  { value: "both", label: "Text and email" },
] as const;

const ROLE_LABELS: Record<string, string> = {
  administrator: "Administrator",
  manager: "Manager",
  contributor: "Contributor",
  viewer: "Viewer",
};

interface ParticipantForm {
  fullName: string;
  companyName: string;
  type: string;
  phone: string;
  email: string;
  preferredChannel: string;
}

const EMPTY_FORM: ParticipantForm = {
  fullName: "",
  companyName: "",
  type: "",
  phone: "",
  email: "",
  preferredChannel: "",
};

// People on the project: field participants (the link users of later tasks)
// and the workspace staff assigned to it.
export default function PeopleTab({
  workspaceId,
  projectId,
  canEdit,
}: {
  workspaceId: string;
  projectId: string;
  canEdit: boolean;
}) {
  const toast = useToast();
  const { user } = useAuth();
  const participantsQuery = useParticipants(projectId);
  const staffQuery = useStaff(workspaceId, projectId);
  const {
    addParticipant,
    updateParticipant,
    removeParticipant,
    assignStaff,
    unassignStaff,
  } = usePeopleMutations(workspaceId, projectId);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<ParticipantRow | null>(null);
  const [form, setForm] = useState<ParticipantForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof ParticipantForm, string>>>({});
  const [staffSheetOpen, setStaffSheetOpen] = useState(false);

  const participants = participantsQuery.data ?? [];
  const staff = staffQuery.data ?? [];
  const assigned = staff.filter((s) => s.assigned);
  const unassigned = staff.filter((s) => !s.assigned);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setSheetOpen(true);
  }

  function openEdit(row: ParticipantRow) {
    setEditing(row);
    setForm({
      fullName: row.full_name,
      companyName: row.company_name ?? "",
      type: row.type,
      phone: row.phone ?? "",
      email: row.email ?? "",
      preferredChannel: row.preferred_channel,
    });
    setErrors({});
    setSheetOpen(true);
  }

  function set<K extends keyof ParticipantForm>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const next: Partial<Record<keyof ParticipantForm, string>> = {};
    const phone = form.phone.trim();
    const email = form.email.trim();

    if (form.fullName.trim() === "") next.fullName = "Enter their name.";
    if (form.type === "") next.type = "Pick what they do on this install.";
    if (form.preferredChannel === "") next.preferredChannel = "Pick how to reach them.";
    if (phone === "" && email === "") {
      next.phone = "A phone number or an email is required.";
    }
    if (phone !== "" && !US_PHONE.test(phone)) {
      next.phone = "Enter a US phone number, like (555) 123-4567.";
    }
    if (email !== "" && !/^\S+@\S+\.\S+$/.test(email)) {
      next.email = "That doesn't look like a valid email address.";
    }
    if ((form.preferredChannel === "sms" || form.preferredChannel === "both") && phone === "") {
      next.phone = "Texting them needs a phone number.";
    }
    if ((form.preferredChannel === "email" || form.preferredChannel === "both") && email === "") {
      next.email = "Emailing them needs an email address.";
    }
    setErrors(next);
    if (Object.values(next).some((v) => v !== undefined)) return;

    const values: ParticipantValues = {
      type: form.type,
      fullName: form.fullName.trim(),
      companyName: form.companyName.trim(),
      phone: phone === "" ? "" : normalizeUsPhone(phone),
      email,
      preferredChannel: form.preferredChannel,
    };
    try {
      if (editing === null) {
        await addParticipant.mutateAsync(values);
      } else {
        await updateParticipant.mutateAsync({ id: editing.id, values });
      }
      setSheetOpen(false);
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  async function handleRemove() {
    if (editing === null) return;
    const sure = window.confirm(
      `Remove ${editing.full_name} from this project? Their past activity stays on the record.`,
    );
    if (!sure) return;
    try {
      await removeParticipant.mutateAsync(editing.id);
      setSheetOpen(false);
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  async function handleAssign(userId: string) {
    if (user === null) return;
    setStaffSheetOpen(false);
    try {
      await assignStaff.mutateAsync({ userId, assignedBy: user.id });
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  async function handleUnassign(userId: string, name: string) {
    const sure = window.confirm(`Remove ${name} from this project?`);
    if (!sure) return;
    try {
      await unassignStaff.mutateAsync(userId);
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  const saving = addParticipant.isPending || updateParticipant.isPending;

  return (
    <div className="flex flex-col gap-8">
      <section>
        <h2 className="text-overline text-grey">Field participants</h2>
        <div className="mt-3 flex flex-col gap-3">
          {participantsQuery.isPending ? (
            <p className="text-secondary text-grey">Loading…</p>
          ) : participants.length === 0 ? (
            <EmptyState
              icon={UserRound}
              title="No field participants yet"
              hint={
                canEdit
                  ? "Add the GC, installer, service contractor and the person receiving the handoff."
                  : "The people working this install show up here."
              }
            />
          ) : (
            participants.map((p) => (
              <ItemCard
                key={p.id}
                title={p.full_name}
                caption={[p.company_name, participantTypeLabel(p.type)]
                  .filter(Boolean)
                  .join(" · ")}
                chevron={canEdit}
                onClick={canEdit ? () => openEdit(p) : undefined}
              />
            ))
          )}
          {canEdit && (
            <Button variant="secondary" className="w-full" onClick={openAdd}>
              <Plus strokeWidth={2} />
              Add participant
            </Button>
          )}
        </div>
      </section>

      <section>
        <h2 className="text-overline text-grey">Workspace staff on this project</h2>
        <div className="mt-3 flex flex-col gap-3">
          {staffQuery.isPending ? (
            <p className="text-secondary text-grey">Loading…</p>
          ) : assigned.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Nobody assigned yet"
              hint="Administrators always see every project; assignments give everyone else access."
            />
          ) : (
            assigned.map((s) => (
              <ItemCard
                key={s.userId}
                title={s.name}
                caption={ROLE_LABELS[s.role] ?? s.role}
                trailing={
                  canEdit ? (
                    <button
                      type="button"
                      aria-label={`Remove ${s.name}`}
                      onClick={() => void handleUnassign(s.userId, s.name)}
                      className="flex size-9 items-center justify-center rounded-full text-grey outline-none hover:bg-segment hover:text-ink focus-visible:shadow-focus-ring"
                    >
                      <X size={18} strokeWidth={1.75} />
                    </button>
                  ) : undefined
                }
              />
            ))
          )}
          {canEdit && unassigned.length > 0 && (
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => setStaffSheetOpen(true)}
            >
              <Plus strokeWidth={2} />
              Assign staff
            </Button>
          )}
        </div>
      </section>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={editing === null ? "Add participant" : "Edit participant"}
      >
        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-4 pb-2">
          <Field
            label="Full name"
            value={form.fullName}
            onChange={(e) => set("fullName", e.target.value)}
            error={errors.fullName}
          />
          <Field
            label="Company"
            optional
            value={form.companyName}
            onChange={(e) => set("companyName", e.target.value)}
          />
          <SelectField
            label="Role on this install"
            placeholder="Select"
            options={[...PARTICIPANT_TYPES]}
            value={form.type}
            onChange={(e) => set("type", e.target.value)}
            error={errors.type}
          />
          <Field
            label="Phone"
            optional
            type="tel"
            inputMode="tel"
            placeholder="(555) 123-4567"
            value={form.phone}
            onChange={(e) => set("phone", e.target.value)}
            error={errors.phone}
          />
          <Field
            label="Email"
            optional
            type="email"
            inputMode="email"
            value={form.email}
            onChange={(e) => set("email", e.target.value)}
            error={errors.email}
          />
          <SelectField
            label="Preferred channel"
            placeholder="Select"
            options={[...CHANNELS]}
            value={form.preferredChannel}
            onChange={(e) => set("preferredChannel", e.target.value)}
            error={errors.preferredChannel}
          />
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? "Saving…" : editing === null ? "Add participant" : "Save changes"}
          </Button>
          {editing !== null && (
            <Button
              type="button"
              variant="ghost"
              className="w-full text-error"
              disabled={removeParticipant.isPending}
              onClick={() => void handleRemove()}
            >
              Remove from project
            </Button>
          )}
        </form>
      </Sheet>

      <Sheet
        open={staffSheetOpen}
        onClose={() => setStaffSheetOpen(false)}
        title="Assign staff"
      >
        <div className="flex flex-col gap-3 pb-2">
          {unassigned.map((s) => (
            <ItemCard
              key={s.userId}
              title={s.name}
              caption={ROLE_LABELS[s.role] ?? s.role}
              chevron
              onClick={() => void handleAssign(s.userId)}
            />
          ))}
        </div>
      </Sheet>
    </div>
  );
}
