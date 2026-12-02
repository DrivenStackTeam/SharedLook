import { GENERIC_MESSAGE, NETWORK_MESSAGE } from "@/lib/auth-errors";
import { config } from "@/lib/config";
import { supabase } from "@/lib/supabase";

// A failed API call. The message is written for end users: the API sends
// { error } bodies in plain language, and network failures get the same
// wording the auth helpers use.
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function errorMessageOf(json: unknown): string {
  if (
    typeof json === "object" &&
    json !== null &&
    "error" in json &&
    typeof json.error === "string"
  ) {
    return json.error;
  }
  return GENERIC_MESSAGE;
}

// POST to our own API as the signed-in user. getSession() refreshes an
// expired access token by itself, so the token is read fresh on every call.
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (token === undefined) {
    throw new ApiError(401, "Your session has expired — log in again.");
  }

  let response: Response;
  try {
    response = await fetch(`${config.apiUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, NETWORK_MESSAGE);
  }

  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, errorMessageOf(json));
  }
  return json as T;
}
