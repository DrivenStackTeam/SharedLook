import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useParams } from "react-router";

import { BackBar } from "@/components/layout/BackBar";
import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { StatePicker } from "@/components/ui/state-picker";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/use-auth";
import { errorText } from "@/hooks/use-project";
import { useCreateProject } from "@/hooks/use-projects";

// New project: name, customer, site address and the PO or sales-order number.
// Submitting calls the create_project function, which also assigns the
// creator and writes the first timeline row.
export default function NewProject() {
  const navigate = useNavigate();
  const params = useParams();
  const workspaceId = params["workspaceId"] ?? "";
  const { memberships } = useAuth();
  const toast = useToast();

  const [name, setName] = useState("");
  const [customer, setCustomer] = useState("");
  const [siteAddress, setSiteAddress] = useState("");
  const [siteCity, setSiteCity] = useState("");
  const [siteState, setSiteState] = useState<string | null>(null);
  const [sitePostalCode, setSitePostalCode] = useState("");
  const [externalRef, setExternalRef] = useState("");
  const [nameError, setNameError] = useState("");

  const createProject = useCreateProject(workspaceId);

  const membership = memberships.find((m) => m.workspaceId === workspaceId);
  const canCreate =
    membership !== undefined &&
    (membership.role === "administrator" || membership.role === "manager");
  if (membership !== undefined && !canCreate) {
    return <Navigate to={`/w/${workspaceId}`} replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim() === "") {
      setNameError("Enter a project name.");
      return;
    }
    setNameError("");
    try {
      const projectId = await createProject.mutateAsync({
        name: name.trim(),
        customer: customer.trim(),
        siteAddress: siteAddress.trim(),
        siteCity: siteCity.trim(),
        siteState,
        sitePostalCode: sitePostalCode.trim(),
        externalRef: externalRef.trim(),
      });
      navigate(`/w/${workspaceId}/p/${projectId}`, { replace: true });
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  return (
    <Screen
      width="wide"
      top={<BackBar onBack={() => navigate(`/w/${workspaceId}`)} />}
      footer={
        <Button
          type="submit"
          form="new-project-form"
          className="w-full"
          disabled={createProject.isPending}
        >
          {createProject.isPending ? "Creating…" : "Create project"}
        </Button>
      }
    >
      <form id="new-project-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <h1 className="text-display text-ink">New project</h1>
        <p className="mt-2 text-body-lg text-body">
          Name the install and say where it happens. Equipment, stages and
          people come next.
        </p>

        <Field
          label="Project name"
          placeholder="Lakeview Kitchen – walk-in cooler"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={nameError}
          className="mt-7"
        />
        <Field
          label="Customer"
          optional
          placeholder="Harbor Grill"
          value={customer}
          onChange={(e) => setCustomer(e.target.value)}
          className="mt-5"
        />
        <Field
          label="Site address"
          optional
          autoComplete="street-address"
          value={siteAddress}
          onChange={(e) => setSiteAddress(e.target.value)}
          className="mt-5"
        />
        <div className="mt-5 grid grid-cols-2 gap-4">
          <Field
            label="City"
            optional
            value={siteCity}
            onChange={(e) => setSiteCity(e.target.value)}
          />
          <Field
            label="ZIP code"
            optional
            inputMode="numeric"
            value={sitePostalCode}
            onChange={(e) => setSitePostalCode(e.target.value)}
          />
        </div>
        <div className="mt-5">
          <StatePicker value={siteState} onChange={setSiteState} />
        </div>
        <Field
          label="PO or sales-order number"
          optional
          value={externalRef}
          onChange={(e) => setExternalRef(e.target.value)}
          className="mt-5 mb-4"
        />
      </form>
    </Screen>
  );
}
