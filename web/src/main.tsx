import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

import App from "@/App";
import { APP_NAME, config } from "@/lib/config";
import { queryClient } from "@/lib/query-client";
import "@/index.css";

console.info(`${APP_NAME} web starting — API expected at ${config.apiUrl}`);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
