import { createApp } from "./app";
import { loadConfig } from "./config";
import { createProcessingDeps } from "./processing/deps";
import { startProcessingLoop } from "./processing/loop";
import { processCapture } from "./processing/process-capture";
import { createAdminClient } from "./supabase";

const config = loadConfig();
const supabase = createAdminClient(config);
const deps = createProcessingDeps(config, supabase);

const app = createApp({
  webOrigin: config.webOrigin,
  supabase,
  // Fire-and-forget: processCapture never rejects, and the phone is already
  // polling the capture's status.
  onCaptureSubmitted: (captureId) => void processCapture(deps, captureId),
  // The transcribe-preview endpoint shares the processing clients.
  ai: deps,
});

app.listen(config.port, () => {
  console.log(`SharedLook API listening on http://localhost:${config.port}`);
  console.log(`CORS allows only: ${config.webOrigin}`);
});

// Retries stuck and failed captures, and catches any whose submit-time
// processing never ran (a restart, a crash).
startProcessingLoop(deps);
