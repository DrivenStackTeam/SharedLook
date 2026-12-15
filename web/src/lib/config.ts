// Typed access to the web app's environment variables.
// Importing this module validates them once at startup: if any are missing,
// the app refuses to start and the browser console names the missing ones.

export interface WebConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  apiUrl: string;
  voiceEnabled: boolean;
  askEnabled: boolean;
}

function readConfig(): WebConfig {
  const missing: string[] = [];

  const read = (name: string): string => {
    const value = import.meta.env[name] as string | undefined;
    if (!value) missing.push(name);
    return value ?? "";
  };

  const result: WebConfig = {
    supabaseUrl: read("VITE_SUPABASE_URL"),
    supabasePublishableKey: read("VITE_SUPABASE_PUBLISHABLE_KEY"),
    apiUrl: read("VITE_API_URL"),
    // Optional: voice recording stays on unless it's turned off explicitly.
    voiceEnabled:
      (import.meta.env["VITE_VOICE_ENABLED"] as string | undefined) !==
      "false",
    // Optional, and off by default: the Ask.ai prototype shows only when
    // it's turned on explicitly (the api gates its routes the same way).
    askEnabled:
      (import.meta.env["VITE_ASK_ENABLED"] as string | undefined) === "true",
  };

  if (missing.length > 0) {
    throw new Error(
      `SharedLook web is missing environment variable(s): ${missing.join(", ")}. ` +
        "Copy web/.env.example to web/.env, fill in the values, and restart the dev server.",
    );
  }

  return result;
}

export const config = readConfig();

// The product name, used everywhere the UI shows it. Rename here only.
export const APP_NAME = "SharedLook";
