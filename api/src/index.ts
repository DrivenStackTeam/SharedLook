import { createApp } from "./app";
import type { AskDeps } from "./ask/router";
import { loadConfig } from "./config";
import { createProcessingDeps } from "./processing/deps";
import { startProcessingLoop } from "./processing/loop";
import { processCapture } from "./processing/process-capture";
import { createAdminClient, createUserClient } from "./supabase";

const config = loadConfig();
const supabase = createAdminClient(config);
const deps = createProcessingDeps(config, supabase);

// The Ask.ai prototype shares the AI clients but reads the database as the
// caller, never as the service role.
const ask: AskDeps | undefined = config.askEnabled
  ? {
      admin: supabase,
      createUserClient: (token) => createUserClient(config, token),
      anthropic: deps.anthropic,
      openai: deps.openai,
      config,
    }
  : undefined;

const app = createApp({
  webOrigin: config.webOrigin,
  supabase,
  // Fire-and-forget: processCapture never rejects, and the phone is already
  // polling the capture's status.
  onCaptureSubmitted: (captureId) => void processCapture(deps, captureId),
  // The transcribe-preview endpoint shares the processing clients.
  ai: deps,
  ask,
});

app.listen(config.port, () => {
  console.log(`SharedLook API listening on http://localhost:${config.port}`);
  console.log(`CORS allows only: ${config.webOrigin}`);
  if (config.askEnabled) console.log("Ask.ai routes are on (ASK_ENABLED)");
});

// Retries stuck and failed captures, and catches any whose submit-time
// processing never ran (a restart, a crash).
startProcessingLoop(deps);
