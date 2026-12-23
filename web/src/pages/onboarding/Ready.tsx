import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate } from "react-router";

import Screen from "@/components/layout/Screen";
import { LogoMarkOnInk } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { useActiveMembership } from "@/hooks/use-auth";
import { supabase } from "@/lib/supabase";

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

// F20 — the dark "workspace is ready" moment right after activation.
export default function Ready() {
  const navigate = useNavigate();
  const workspace = useActiveMembership();

  const planQuery = useQuery({
    queryKey: ["workspace-limits", workspace?.workspaceId],
    enabled: workspace !== null,
    queryFn: async () => {
      if (workspace === null) return null;
      const { data, error } = await supabase
        .from("workspace_limits")
        .select("plan")
        .eq("workspace_id", workspace.workspaceId)
        .maybeSingle();
      if (error) throw error;
      return data?.plan ?? null;
    },
  });

  if (workspace === null) return <Navigate to="/" replace />;

  const plan = capitalize(planQuery.data ?? "pilot");

  return (
    <Screen
      ink
      footer={
        <Button
          variant="on-ink"
          className="w-full"
          onClick={() => navigate(`/w/${workspace.workspaceId}`)}
        >
          Go to workspace
        </Button>
      }
    >
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <LogoMarkOnInk />
        <h1 className="mt-6 text-display text-paper">
          Your workspace is ready
        </h1>
        <p className="mt-3 text-body-lg text-paper-secondary">
          {workspace.workspaceName} is active on {plan}. You can invite your
          team now or anytime later.
        </p>
      </div>
    </Screen>
  );
}
