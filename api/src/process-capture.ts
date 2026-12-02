// Where Phase 4 (AI processing) begins: turning a submitted capture into a
// transcript, proposed changes and a client draft. Submitting only flips the
// capture to pending; this hook is called right after, so processing can be
// added without touching the endpoint.
export function startCaptureProcessing(captureId: string): void {
  // Intentionally empty until Phase 4.
  void captureId;
}
