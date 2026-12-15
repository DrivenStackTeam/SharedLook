import {
  Briefcase,
  ClipboardCheck,
  LogOut,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import { Link, NavLink, Outlet, useLocation } from "react-router";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { canEditJobs } from "@/hooks/use-jobs";
import { useReviewCount } from "@/hooks/use-review";
import { APP_NAME, config } from "@/lib/config";
import { cn } from "@/lib/utils";

interface NavItem {
  to: string;
  label: string;
  icon: typeof Briefcase;
  // The bottom nav's grid holds 3 or 4 tabs; anything marked desktopOnly
  // stays out of it (Ask gets a floating button on phones instead).
  desktopOnly?: boolean;
}

// Crew get no Review entry at all — the route guard backs this up.
function useNavItems(): NavItem[] {
  const { membership } = useAuth();
  const items: NavItem[] = [
    { to: "/projects", label: "Projects", icon: Briefcase },
  ];
  if (canEditJobs(membership?.role)) {
    items.push({ to: "/review", label: "Review", icon: ClipboardCheck });
  }
  items.push({ to: "/team", label: "Team", icon: Users });
  if (config.askEnabled) {
    items.push({ to: "/ask", label: "Ask", icon: Sparkles, desktopOnly: true });
  }
  return items;
}

// How many captures are waiting for a decision. The hook polls only while a
// capture is still processing; otherwise decisions and submits refresh it.
function useReviewBadge(): number {
  const { data } = useReviewCount();
  return data?.captures ?? 0;
}

function initialsOf(name: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  return initials === "" ? "?" : initials;
}

// Desktop navigation, hidden on phones.
function Sidebar() {
  const { membership, signOut } = useAuth();
  const navItems = useNavItems();
  const reviewCount = useReviewBadge();
  const orgName = membership?.organizationName ?? "";

  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r bg-card md:flex">
      <div className="flex items-center gap-2.5 border-b px-4 py-4">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary font-bold text-primary-foreground">
          {initialsOf(orgName)}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-foreground">{orgName}</p>
          <p className="text-xs text-muted-foreground">{APP_NAME}</p>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-2.5 py-3">
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn(
                "flex min-h-11 items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium",
                isActive
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-secondary",
              )
            }
          >
            <Icon className="size-4" />
            {label}
            {to === "/review" && reviewCount > 0 && (
              <span className="ml-auto flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                {reviewCount}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="border-t px-2.5 py-3">
        <p className="truncate px-2.5 text-sm font-semibold text-foreground">
          {membership?.fullName ?? ""}
        </p>
        <p className="px-2.5 text-xs text-muted-foreground capitalize">
          {membership?.role ?? ""}
        </p>
        <Button
          variant="ghost"
          onClick={() => void signOut()}
          className="mt-2 min-h-11 w-full justify-start gap-2.5 rounded-xl px-2.5 text-muted-foreground"
        >
          <LogOut className="size-4" />
          Sign out
        </Button>
      </div>
    </aside>
  );
}

// Phone navigation, hidden at desktop width.
function BottomNav() {
  const navItems = useNavItems();
  const reviewCount = useReviewBadge();
  const tabs: NavItem[] = [
    ...navItems.filter((item) => item.desktopOnly !== true),
    { to: "/me", label: "Me", icon: UserRound },
  ];

  return (
    <nav
      className={cn(
        "grid shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden",
        // Literal class names: Tailwind can't build them from a variable.
        tabs.length === 4 ? "grid-cols-4" : "grid-cols-3",
      )}
    >
      {tabs.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            cn(
              "flex min-h-14 flex-col items-center justify-center gap-0.5",
              isActive ? "text-foreground" : "text-muted-foreground",
            )
          }
        >
          <span className="relative">
            <Icon className="size-6" />
            {to === "/review" && reviewCount > 0 && (
              <span className="absolute -top-1 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                {reviewCount}
              </span>
            )}
          </span>
          <span className="text-[11px] font-medium">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

// The phone's way to Ask: a floating button above the bottom nav, since the
// nav's grid is full. Hidden on the Ask screen itself.
function AskFab() {
  const { pathname } = useLocation();
  if (!config.askEnabled || pathname.startsWith("/ask")) return null;
  return (
    <Link
      to="/ask"
      aria-label="Ask"
      className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg active:opacity-90 md:hidden"
    >
      <Sparkles className="size-6" aria-hidden="true" />
    </Link>
  );
}

export default function AppShell() {
  return (
    <div className="flex h-dvh bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-8">
          <Outlet />
        </main>
        <BottomNav />
      </div>
      <AskFab />
    </div>
  );
}
