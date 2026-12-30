import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";

import { BackBar } from "@/components/layout/BackBar";
import Screen from "@/components/layout/Screen";
import { Note } from "@/components/ui/note";
import { TabRow } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/use-auth";
import { useProject } from "@/hooks/use-project";

import EquipmentTab from "./EquipmentTab";
import OverviewTab from "./OverviewTab";
import PeopleTab from "./PeopleTab";
import TimelineTab from "./TimelineTab";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "equipment", label: "Equipment" },
  { id: "people", label: "People" },
  { id: "timeline", label: "Timeline" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// The project page (Figma A3/A4 adapted to this build's tabs): header with
// the project name and site, then Overview · Equipment · People · Timeline.
export default function ProjectPage() {
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const workspaceId = params["workspaceId"] ?? "";
  const projectId = params["projectId"] ?? "";
  const { memberships } = useAuth();

  const membership = memberships.find((m) => m.workspaceId === workspaceId);
  const canEdit =
    membership !== undefined &&
    (membership.role === "administrator" || membership.role === "manager");

  const projectQuery = useProject(projectId);

  if (workspaceId === "" || projectId === "") return <Navigate to="/" replace />;

  const rawTab = searchParams.get("tab");
  const tab: TabId = TABS.some((t) => t.id === rawTab)
    ? (rawTab as TabId)
    : "overview";

  const project = projectQuery.data ?? null;
  const site = [
    project?.site_city,
    project?.site_state,
  ]
    .filter(Boolean)
    .join(", ");
  const subtitle = [project?.customer_name, site].filter(Boolean).join(" · ");

  return (
    <Screen width="wide" top={<BackBar onBack={() => navigate(`/w/${workspaceId}`)} />}>
      {projectQuery.isPending ? (
        <p className="mt-4 text-secondary text-grey">Loading…</p>
      ) : project === null ? (
        <div className="mt-4">
          <Note tone="error">
            This project doesn’t exist or you don’t have access to it.
          </Note>
        </div>
      ) : (
        <>
          <p className="text-overline text-grey">Project</p>
          <h1 className="mt-1 text-display text-ink">{project.name}</h1>
          {subtitle !== "" && (
            <p className="mt-1.5 text-body-lg text-body">{subtitle}</p>
          )}
          {project.external_ref !== null && (
            <p className="mt-0.5 text-secondary text-grey">
              PO {project.external_ref}
            </p>
          )}

          <div className="mt-5">
            <TabRow
              tabs={TABS}
              value={tab}
              onChange={(next) =>
                setSearchParams(next === "overview" ? {} : { tab: next }, {
                  replace: true,
                })
              }
            />
          </div>

          <div className="mt-5 pb-6">
            {tab === "overview" && (
              <OverviewTab
                workspaceId={workspaceId}
                projectId={projectId}
                canEdit={canEdit}
              />
            )}
            {tab === "equipment" && (
              <EquipmentTab
                workspaceId={workspaceId}
                projectId={projectId}
                canEdit={canEdit}
              />
            )}
            {tab === "people" && (
              <PeopleTab
                workspaceId={workspaceId}
                projectId={projectId}
                canEdit={canEdit}
              />
            )}
            {tab === "timeline" && <TimelineTab projectId={projectId} />}
          </div>
        </>
      )}
    </Screen>
  );
}
