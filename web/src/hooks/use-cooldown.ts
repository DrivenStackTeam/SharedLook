import { useEffect, useState } from "react";

// Counts down once per second. Used for the "Resend code in 0:42" labels:
// restart() rearms it after each resend.
export function useCooldown(seconds: number) {
  const [remaining, setRemaining] = useState(seconds);
  const running = remaining > 0;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(
      () => setRemaining((r) => Math.max(0, r - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [running]);

  return {
    running,
    label: formatCooldown(remaining),
    restart: () => setRemaining(seconds),
  };
}

export function formatCooldown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes)}:${String(seconds).padStart(2, "0")}`;
}
