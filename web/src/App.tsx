import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";

import { ToastProvider } from "@/components/ui/toast";
import Invite from "@/pages/Invite";
import Login from "@/pages/Login";
import ResetNew from "@/pages/ResetNew";
import ResetRequest from "@/pages/ResetRequest";
import SignUp from "@/pages/SignUp";
import Verify from "@/pages/Verify";
import Workspace from "@/pages/Workspace";
import EquipmentRecord from "@/pages/projects/EquipmentRecord";
import ImportCsv from "@/pages/projects/ImportCsv";
import NewProject from "@/pages/projects/NewProject";
import ProjectPage from "@/pages/projects/ProjectPage";
import StageEditor from "@/pages/projects/StageEditor";
import Activate from "@/pages/onboarding/Activate";
import ActivateCode from "@/pages/onboarding/ActivateCode";
import Activities from "@/pages/onboarding/Activities";
import Company from "@/pages/onboarding/Company";
import CreateWorkspace from "@/pages/onboarding/CreateWorkspace";
import OnboardingLayout from "@/pages/onboarding/OnboardingLayout";
import Ready from "@/pages/onboarding/Ready";
import { Guard, RootRedirect } from "@/routes/guards";

// Teresa's admin area: its own chunk, fetched only when /platform is opened.
const PlatformRoutes = lazy(() => import("@/pages/platform/PlatformRoutes"));

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        <Route path="/" element={<RootRedirect />} />

        <Route
          path="/login"
          element={
            <Guard area="public">
              <Login />
            </Guard>
          }
        />
        <Route
          path="/signup"
          element={
            <Guard area="public">
              <SignUp />
            </Guard>
          }
        />
        <Route
          path="/invite"
          element={
            <Guard area="public">
              <Invite />
            </Guard>
          }
        />

        <Route
          path="/verify"
          element={
            <Guard area="verify">
              <Verify />
            </Guard>
          }
        />

        <Route
          path="/reset"
          element={
            <Guard area="reset">
              <ResetRequest />
            </Guard>
          }
        />
        <Route
          path="/reset/new"
          element={
            <Guard area="reset">
              <ResetNew />
            </Guard>
          }
        />

        <Route
          path="/onboarding/new"
          element={
            <Guard area="onboarding">
              <CreateWorkspace />
            </Guard>
          }
        />

        {/* Company details and activities share a draft via OnboardingLayout. */}
        <Route
          element={
            <Guard area="onboarding">
              <OnboardingLayout />
            </Guard>
          }
        >
          <Route path="/onboarding/company" element={<Company />} />
          <Route path="/onboarding/activities" element={<Activities />} />
        </Route>

        <Route
          path="/onboarding/activate"
          element={
            <Guard area="activate">
              <Activate />
            </Guard>
          }
        />
        <Route
          path="/onboarding/activate/code"
          element={
            <Guard area="activate">
              <ActivateCode />
            </Guard>
          }
        />
        <Route
          path="/onboarding/ready"
          element={
            <Guard area="workspace">
              <Ready />
            </Guard>
          }
        />

        <Route
          path="/w/:workspaceId"
          element={
            <Guard area="workspace">
              <Workspace />
            </Guard>
          }
        />
        <Route
          path="/w/:workspaceId/projects/new"
          element={
            <Guard area="workspace">
              <NewProject />
            </Guard>
          }
        />
        <Route
          path="/w/:workspaceId/p/:projectId"
          element={
            <Guard area="workspace">
              <ProjectPage />
            </Guard>
          }
        />
        <Route
          path="/w/:workspaceId/p/:projectId/equipment/import"
          element={
            <Guard area="workspace">
              <ImportCsv />
            </Guard>
          }
        />
        <Route
          path="/w/:workspaceId/p/:projectId/equipment/new"
          element={
            <Guard area="workspace">
              <EquipmentRecord />
            </Guard>
          }
        />
        <Route
          path="/w/:workspaceId/p/:projectId/equipment/:equipmentId"
          element={
            <Guard area="workspace">
              <EquipmentRecord />
            </Guard>
          }
        />
        <Route
          path="/w/:workspaceId/p/:projectId/stages/:stageId"
          element={
            <Guard area="workspace">
              <StageEditor />
            </Guard>
          }
        />

        <Route
          path="/platform/*"
          element={
            <Suspense fallback={null}>
              <PlatformRoutes />
            </Suspense>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider>
  );
}
