import logoLockupUrl from "@/assets/logo-lockup.svg";
import logoMarkOnInkUrl from "@/assets/logo-mark-on-ink.svg";
import logoMarkUrl from "@/assets/logo-mark.svg";
import { cn } from "@/lib/utils";

// The approved SharedLook artwork (exported from the design file).
// Never recolor, rotate or reshape; scale proportionally.

export function LogoLockup({ className }: { className?: string }) {
  return (
    <img
      src={logoLockupUrl}
      alt="SharedLook"
      className={cn("h-9 w-auto", className)}
    />
  );
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <img
      src={logoMarkUrl}
      alt="SharedLook"
      className={cn("size-14", className)}
    />
  );
}

export function LogoMarkOnInk({ className }: { className?: string }) {
  return (
    <img
      src={logoMarkOnInkUrl}
      alt="SharedLook"
      className={cn("size-16", className)}
    />
  );
}
