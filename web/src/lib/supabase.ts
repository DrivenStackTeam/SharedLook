import type { Database } from "@sharedlook/shared";
import { createClient } from "@supabase/supabase-js";

import { config } from "@/lib/config";

// The browser talks to Supabase with the publishable key only; Row Level
// Security decides what each user can see. Sessions persist in localStorage
// by default, so a signed-in user survives a page refresh.
export const supabase = createClient<Database>(
  config.supabaseUrl,
  config.supabasePublishableKey,
);
