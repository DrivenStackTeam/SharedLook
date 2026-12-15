// Typed access to the API's environment variables.
// loadConfig() is called once at startup: if anything is missing, the process
// refuses to start and the error names every missing variable.

export interface ApiConfig {
  supabaseUrl: string;
  supabaseSecretKey: string;
  supabasePublishableKey: string;
  webOrigin: string;
  port: number;
  anthropicApiKey: string;
  anthropicModel: string;
  anthropicInputUsdPerMtok: number;
  anthropicOutputUsdPerMtok: number;
  // Empty means "no key yet": voice notes are skipped, typed notes still work.
  openaiApiKey: string;
  transcribeModel: string;
  transcribeUsdPerMinute: number;
  // The Ask.ai prototype routes exist only when ASK_ENABLED is exactly "true".
  askEnabled: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const missing: string[] = [];
  const malformed: string[] = [];

  const read = (name: string): string => {
    const value = env[name];
    if (!value) missing.push(name);
    return value ?? "";
  };

  const readNumber = (name: string): number => {
    const value = Number(read(name));
    if (Number.isNaN(value) || value < 0) malformed.push(name);
    return value;
  };

  const config: ApiConfig = {
    supabaseUrl: read("SUPABASE_URL"),
    supabaseSecretKey: read("SUPABASE_SECRET_KEY"),
    supabasePublishableKey: read("SUPABASE_PUBLISHABLE_KEY"),
    webOrigin: read("WEB_ORIGIN"),
    port: Number(env.PORT ?? "8787"),
    anthropicApiKey: read("ANTHROPIC_API_KEY"),
    anthropicModel: read("ANTHROPIC_MODEL"),
    anthropicInputUsdPerMtok: readNumber("ANTHROPIC_INPUT_USD_PER_MTOK"),
    anthropicOutputUsdPerMtok: readNumber("ANTHROPIC_OUTPUT_USD_PER_MTOK"),
    openaiApiKey: env.OPENAI_API_KEY ?? "",
    transcribeModel: read("TRANSCRIBE_MODEL"),
    transcribeUsdPerMinute: readNumber("TRANSCRIBE_USD_PER_MINUTE"),
    askEnabled: env.ASK_ENABLED === "true",
  };

  if (missing.length > 0) {
    throw new Error(
      `SharedLook API is missing environment variable(s): ${missing.join(", ")}. ` +
        "Copy api/.env.example to api/.env and fill in the values.",
    );
  }

  if (malformed.length > 0) {
    throw new Error(
      `These environment variable(s) must be plain non-negative numbers: ${malformed.join(", ")}.`,
    );
  }

  if (!Number.isInteger(config.port) || config.port <= 0) {
    throw new Error(`PORT must be a positive number, got "${env.PORT}".`);
  }

  return config;
}
