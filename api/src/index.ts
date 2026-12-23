import { createApp } from "./app";
import { loadConfig } from "./config";
import { createAdminClient } from "./supabase";

const config = loadConfig();
const supabase = createAdminClient(config);

const app = createApp({
  webOrigin: config.webOrigin,
  supabase,
});

app.listen(config.port, () => {
  console.log(`SharedLook API listening on http://localhost:${config.port}`);
  console.log(`CORS allows only: ${config.webOrigin}`);
});
