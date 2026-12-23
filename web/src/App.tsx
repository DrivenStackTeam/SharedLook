import { Navigate, Route, Routes } from "react-router";

import Home from "@/pages/Home";
import Login from "@/pages/Login";
import SetPassword from "@/pages/SetPassword";
import SignUp from "@/pages/SignUp";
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
        path="/home"
        element={
          <Guard area="app">
            <Home />
          </Guard>
        }
      />
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  );
}
