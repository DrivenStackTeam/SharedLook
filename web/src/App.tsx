import { Navigate, Route, Routes } from "react-router";

import AppShell from "@/components/layout/AppShell";
import Capture from "@/pages/Capture";
import JobDetail from "@/pages/JobDetail";
import Jobs from "@/pages/Jobs";
import JobNew from "@/pages/JobNew";
import Login from "@/pages/Login";
import Me from "@/pages/Me";
import OnboardingCompany from "@/pages/OnboardingCompany";
import SetPassword from "@/pages/SetPassword";
import SignUp from "@/pages/SignUp";
import Team from "@/pages/Team";
import { Guard } from "@/routes/guards";

export default function App() {
  return (
    <Routes>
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
        <Route path="/team" element={<Team />} />
        <Route path="/me" element={<Me />} />
      </Route>
      <Route path="*" element={<Navigate to="/jobs" replace />} />
    </Routes>
  );
}
