import { Navigate, Route, Routes, useLocation } from "react-router";

import AppShell from "@/components/layout/AppShell";
import Ask from "@/pages/Ask";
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
import UpdateDetail from "@/pages/UpdateDetail";
import { Guard, RoleGuard } from "@/routes/guards";
import { config } from "@/lib/config";

// Jobs became Projects, but links and bookmarks to /jobs/... live on in
// texts and browser histories. One catch-all swaps the prefix and keeps the
// rest of the path, the id included.
function LegacyJobsRedirect() {
  const location = useLocation();
  const to =
    location.pathname.replace(/^\/jobs/, "/projects") +
    location.search +
    location.hash;
  return <Navigate to={to} replace />;
}

export default function App() {
  return (
    <Routes>
      {/* The homeowner's page. Deliberately outside every guard: it has no
          login, and Guard area="public" would bounce a signed-in owner who
          opens their own client link to /projects. */}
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
        <Route path="/projects" element={<Jobs />} />
        <Route path="/projects/new" element={<JobNew />} />
        <Route path="/projects/:id" element={<JobDetail />} />
        <Route path="/projects/:id/capture" element={<Capture />} />
        <Route path="/projects/:id/updates/:captureId" element={<UpdateDetail />} />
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
        {/* Off by default: without the flag, /ask falls through to the
            catch-all redirect below, as if it never existed. */}
        {config.askEnabled && <Route path="/ask" element={<Ask />} />}
      </Route>
      <Route path="/jobs/*" element={<LegacyJobsRedirect />} />
      <Route path="*" element={<Navigate to="/projects" replace />} />
    </Routes>
  );
}
