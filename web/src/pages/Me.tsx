import { LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

export default function Me() {
  const { user, membership, signOut } = useAuth();

  return (
    <div className="mx-auto w-full max-w-md">
      <header className="mb-5">
        <h1 className="text-2xl font-bold text-foreground">Me</h1>
      </header>
      <div className="flex flex-col gap-1 rounded-3xl border bg-card p-5">
        <p className="text-base font-semibold text-foreground">
          {membership?.fullName ?? ""}
        </p>
        <p className="text-sm text-muted-foreground">{user?.email ?? ""}</p>
        <p className="text-sm text-muted-foreground">
          {membership?.organizationName ?? ""} ·{" "}
          <span className="capitalize">{membership?.role ?? ""}</span>
        </p>
      </div>
      <Button
        variant="outline"
        onClick={() => void signOut()}
        className="mt-4 h-13 w-full gap-2 rounded-full text-base font-semibold"
      >
        <LogOut className="size-5" />
        Sign out
      </Button>
    </div>
  );
}
