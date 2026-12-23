// Friendly messages for everything that can go wrong while signing up,
// logging in or creating a company. Raw error objects never reach the UI.

const authMessages: Record<string, string> = {
  invalid_credentials:
    "That email and password don’t match. Try again or reset your password.",
  user_already_exists: "That email already has an account — sign in instead.",
  email_exists: "That email already has an account — sign in instead.",
  weak_password: "That password is too weak — use at least 8 characters.",
  validation_failed: "That doesn’t look like a valid email address.",
  over_request_rate_limit: "Too many attempts — wait a minute and try again.",
  signup_disabled: "Sign-ups are switched off right now.",
};

export const NETWORK_MESSAGE =
  "Can't reach the server — check your connection and try again.";
export const GENERIC_MESSAGE = "Something went wrong — please try again.";

interface ErrorShape {
  code?: string;
  status?: number;
  message?: string;
}

function shapeOf(error: unknown): ErrorShape {
  if (typeof error === "object" && error !== null) {
    const { code, status, message } = error as ErrorShape;
    return {
      code: typeof code === "string" ? code : undefined,
      status: typeof status === "number" ? status : undefined,
      message: typeof message === "string" ? message : undefined,
    };
  }
  return {};
}

function isNetworkError(shape: ErrorShape): boolean {
  if (shape.status === 0) return true;
  return shape.message !== undefined && /fetch|network/i.test(shape.message);
}

export function friendlyAuthError(error: unknown): string {
  const shape = shapeOf(error);
  if (shape.code !== undefined && shape.code in authMessages) {
    return authMessages[shape.code];
  }
  if (isNetworkError(shape)) return NETWORK_MESSAGE;
  return GENERIC_MESSAGE;
}

// Database functions raise their errors with messages written for end users
// (Postgres code P0001), e.g. "You already belong to a company." — those
// pass through unchanged.
export function friendlyRpcError(error: unknown): string {
  const shape = shapeOf(error);
  if (shape.code === "P0001" && shape.message !== undefined) {
    return shape.message;
  }
  if (isNetworkError(shape)) return NETWORK_MESSAGE;
  return GENERIC_MESSAGE;
}
