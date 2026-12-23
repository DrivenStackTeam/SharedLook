import { useNavigate } from "react-router";

import { BackBar } from "@/components/layout/BackBar";
import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { LogoLockup } from "@/components/logo";

// Placeholder — invitations are built in a later task. "Accept invitation"
// on the sign-in screen needs somewhere real to land in the meantime.
export default function Invite() {
  const navigate = useNavigate();

  return (
    <Screen
      top={<BackBar onBack={() => navigate("/login")} />}
      footer={
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => navigate("/login")}
        >
          Back to sign in
        </Button>
      }
    >
      <LogoLockup />
      <h1 className="mt-8 text-display text-ink">Accept an invitation</h1>
      <p className="mt-2 text-body-lg text-body">
        Invitations aren’t ready yet. If someone invited you to their
        workspace, ask them to send the invitation again once this page is
        live.
      </p>
    </Screen>
  );
}
