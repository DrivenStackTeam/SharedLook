import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

// Placeholder landing screen while the workspace onboarding and app screens
// are being built. It lists the signed-in person's workspaces with their
// status, which is also a quick way to see RLS working from the browser.

const STATUS_LABEL: Record<string, string> = {
  pending_activation: "Pending activation",
  active: "Active",
  suspended: "Suspended",
  closed: "Closed",
};

export default function Home() {
  const { user, memberships, signOut } = useAuth();

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-6 py-10">
      <header>
        <h1 className="text-xl font-semibold">SharedLook</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Signed in as {user?.email ?? "…"}
        </p>
      </header>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Your workspaces
        </h2>
        {memberships.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No workspaces yet. Workspace setup arrives with the next build
            step.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {memberships.map((m) => (
              <li
                key={m.workspaceId}
                className="rounded-lg border p-3 text-sm"
              >
                <span className="font-medium">{m.workspaceName}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  {m.role}
                  {m.isOwner ? " (owner)" : ""}
                  {" · "}
                  {STATUS_LABEL[m.workspaceStatus] ?? m.workspaceStatus}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div>
        <Button variant="outline" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </main>
  );
}
