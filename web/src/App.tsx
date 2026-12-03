import { Navigate, Route, Routes } from "react-router";

import AppShell from "@/components/layout/AppShell";
import Capture from "@/pages/Capture";
import ClientTracking from "@/pages/ClientTracking";
import JobDetail from "@/pages/JobDetail";
import Jobs from "@/pages/Jobs";
import JobNew from "@/pages/JobNew";
import Login from "@/pages/Login";
import Me from "@/pages/Me";
import OnboardingCompany from "@/pages/OnboardingCompany";
import Review from "@/pages/Review";
import ReviewCapture from "@/pages/ReviewCapture";
import SetPassword from "@/pages/SetPassword";
import SignUp from "@/pages/SignUp";
import Team from "@/pages/Team";
import { Guard, RoleGuard } from "@/routes/guards";

export default function App() {
  return (
    <Routes>
      {/* The homeowner's page. Deliberately outside every guard: it has no
          login, and Guard area="public" would bounce a signed-in owner who
          opens their own client link to /jobs. */}
      <Route path="/c/:token" element={<ClientTracking />} />
      <Route
        path="/signup"
        element={
          <Guard area="public">
            <SignUp />
          </Guard>
        }
      />
      <Route
        path="/login"
        element={
          <Guard area="public">
            <Login />
          </Guard>
        }
      />
      <Route
        path="/set-password"
        element={
          <Guard area="set-password">
            <SetPassword />
          </Guard>
        }
      />
      <Route
        path="/onboarding/company"
        element={
          <Guard area="onboarding">
            <OnboardingCompany />
          </Guard>
        }
      />
      <Route
        element={
          <Guard area="app">
            <AppShell />
          </Guard>
        }
      >
        <Route path="/jobs" element={<Jobs />} />
        <Route path="/jobs/new" element={<JobNew />} />
        <Route path="/jobs/:id" element={<JobDetail />} />
        <Route path="/jobs/:id/capture" element={<Capture />} />
        {/* Crew get no review route at all. */}
        <Route
          path="/review"
          element={
            <RoleGuard>
              <Review />
            </RoleGuard>
          }
        />
        <Route
          path="/review/:captureId"
          element={
            <RoleGuard>
              <ReviewCapture />
            </RoleGuard>
          }
        />
        <Route path="/team" element={<Team />} />
        <Route path="/me" element={<Me />} />
      </Route>
      <Route path="*" element={<Navigate to="/jobs" replace />} />
    </Routes>
  );
}
