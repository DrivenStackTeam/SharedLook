import { createApp } from "./app";
import { loadConfig } from "./config";

const config = loadConfig();
const app = createApp(config.webOrigin);

app.listen(config.port, () => {
  console.log(`SharedLook API listening on http://localhost:${config.port}`);
  console.log(`CORS allows only: ${config.webOrigin}`);
});
