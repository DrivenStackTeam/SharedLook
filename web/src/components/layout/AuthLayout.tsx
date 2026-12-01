import type { ReactNode } from "react";

import { APP_NAME } from "@/lib/config";

// Shared frame for the signed-out screens: wordmark on top, one card,
// a footer line for the login/signup cross-link.
export default function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="min-h-dvh bg-background">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <div className="flex size-10 items-center justify-center rounded-xl bg-accent text-base font-bold text-accent-foreground">
            {APP_NAME.charAt(0)}
          </div>
          <p className="text-2xl font-bold text-foreground">{APP_NAME}</p>
        </div>
        <div className="flex flex-col gap-4 rounded-3xl border bg-card p-5">
          <header>
            <h1 className="text-xl font-bold text-foreground">{title}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>
          </header>
          {children}
        </div>
        {footer !== undefined && (
          <div className="mt-4 text-center text-sm text-muted-foreground">
            {footer}
          </div>
        )}
      </div>
    </main>
  );
}
