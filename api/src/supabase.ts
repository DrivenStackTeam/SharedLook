import { createClient } from "@supabase/supabase-js";
import type { Database } from "@sharedlook/shared";

import type { ApiConfig } from "./config";

// The admin client carries the secret key and bypasses RLS, so it exists
// only here in api/. Nothing from it — keys, tokens, user records — may be
// logged or sent to a browser beyond what a route deliberately returns.
export function createAdminClient(
  config: Pick<ApiConfig, "supabaseUrl" | "supabaseSecretKey">,
) {
  return createClient<Database>(config.supabaseUrl, config.supabaseSecretKey, {
    // Server-side: there is no session to persist or refresh.
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export type AdminClient = ReturnType<typeof createAdminClient>;
