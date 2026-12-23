import { z } from "zod";

// ---------------------------------------------------------------------------
// Platform admin area: request/response shapes shared by the api routes and
// Teresa's admin pages. The database functions are the final authority.

export const WORKSPACE_PLANS = [
  "pilot",
  "professional",
  "business",
  "enterprise",
] as const;

export const suspendWorkspaceBodySchema = z.object({
  reason: z.string().trim().min(1, "A reason is required.").max(500),
});
export type SuspendWorkspaceBody = z.infer<typeof suspendWorkspaceBodySchema>;

export const createActivationCodeBodySchema = z.object({
  label: z.string().trim().min(1, "A label is required.").max(200),
  plan: z.enum(WORKSPACE_PLANS).default("pilot"),
  seatLimit: z.number().int().min(1).max(10000).optional(),
  maxUses: z.number().int().min(1).max(1000).default(1),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
export type CreateActivationCodeBody = z.infer<
  typeof createActivationCodeBodySchema
>;

// What the list endpoints return, one row each.
export interface PlatformWorkspaceRow {
  id: string;
  name: string;
  state: string | null;
  status: string;
  plan: string | null;
  memberCount: number;
  ownerEmail: string | null;
  createdAt: string;
}

export interface PlatformWorkspaceDetail extends PlatformWorkspaceRow {
  statusReason: string | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  seatLimit: number | null;
  smsMonthlyLimit: number | null;
  businessActivities: string[];
  businessActivitiesOther: string | null;
}

export interface PlatformActivationCodeRow {
  id: string;
  label: string | null;
  plan: string | null;
  seatLimit: number | null;
  maxUses: number;
  useCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

// POST /platform/activation-codes answers with the readable code exactly
// once; it is never stored or shown again.
export interface CreatedActivationCode {
  id: string;
  code: string;
  label: string;
  plan: string;
  seatLimit: number | null;
  maxUses: number;
  expiresAt: string | null;
}

export interface PlatformAuditRow {
  id: number;
  occurredAt: string;
  actorKind: string | null;
  actorUserId: string | null;
  workspaceId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: unknown;
}
