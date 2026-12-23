// Typed access to the API's environment variables.
// loadConfig() is called once at startup: if anything is missing, the process
// refuses to start and the error names every missing variable.

export interface ApiConfig {
  supabaseUrl: string;
  supabaseSecretKey: string;
  supabasePublishableKey: string;
  webOrigin: string;
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const missing: string[] = [];

  const read = (name: string): string => {
    const value = env[name];
    if (!value) missing.push(name);
    return value ?? "";
  };

  const config: ApiConfig = {
    supabaseUrl: read("SUPABASE_URL"),
    supabaseSecretKey: read("SUPABASE_SECRET_KEY"),
    supabasePublishableKey: read("SUPABASE_PUBLISHABLE_KEY"),
    webOrigin: read("WEB_ORIGIN"),
    port: Number(env.PORT ?? "8787"),
  };

  if (missing.length > 0) {
    throw new Error(
      `SharedLook API is missing environment variable(s): ${missing.join(", ")}. ` +
        "Copy api/.env.example to api/.env and fill in the values.",
    );
  }

  if (!Number.isInteger(config.port) || config.port <= 0) {
    throw new Error(`PORT must be a positive number, got "${env.PORT}".`);
  }

  return config;
}
