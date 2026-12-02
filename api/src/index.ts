import { createApp } from "./app";
import { loadConfig } from "./config";
import { createAdminClient } from "./supabase";

const config = loadConfig();
const app = createApp({
  webOrigin: config.webOrigin,
  supabase: createAdminClient(config),
});

app.listen(config.port, () => {
  console.log(`SharedLook API listening on http://localhost:${config.port}`);
  console.log(`CORS allows only: ${config.webOrigin}`);
});
