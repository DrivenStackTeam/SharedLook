import {
  createActivationCodeBodySchema,
  suspendWorkspaceBodySchema,
  type CreatedActivationCode,
  type PlatformActivationCodeRow,
  type PlatformAuditRow,
  type PlatformWorkspaceDetail,
  type PlatformWorkspaceRow,
} from "@sharedlook/shared";
import { Router, type Response } from "express";
import { z } from "zod";

import {
  generateActivationCode,
  hashActivationCode,
} from "./activation-codes";
import type { AuthedLocals } from "./auth";
import { requirePlatformAdmin } from "./platform-auth";
import type { AdminClient } from "./supabase";

const NOT_FOUND = { error: "Not found." } as const;
const uuidSchema = z.uuid();

// The platform database functions raise their refusals as P0001 with
// messages written for the admin ("Suspending needs a reason.", "That code
// was already revoked."); those pass through as a 400. Anything else is a
// real failure and becomes the generic 500.
function rpcFailure(error: { code?: string; message: string }): never {
  if (error.code === "P0001") {
    throw Object.assign(new Error(error.message), {
      status: 400,
      expose: true,
    });
  }
  throw new Error(`platform function failed: ${error.message}`);
}

export function createPlatformRouter(supabase: AdminClient) {
  const router = Router();

  // Every route behind the same gate: non-admins see only a 404.
  router.use("/platform", requirePlatformAdmin(supabase));

  // Owner emails live in auth.users; look each unique id up once per request.
  async function emailsOf(
    userIds: string[],
  ): Promise<Map<string, string | null>> {
    const unique = [...new Set(userIds)];
    const entries = await Promise.all(
      unique.map(async (id): Promise<[string, string | null]> => {
        const { data, error } = await supabase.auth.admin.getUserById(id);
        return [id, error === null ? (data.user.email ?? null) : null];
      }),
    );
    return new Map(entries);
  }

  router.get("/platform/workspaces", async (req, res) => {
    const search =
      typeof req.query["search"] === "string" ? req.query["search"].trim() : "";

    let query = supabase
      .from("workspaces")
      .select(
        "id, name, state, status, created_at, workspace_limits(plan), memberships(user_id, is_owner)",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (search !== "") {
      query = query.ilike("name", `%${search}%`);
    }
    const { data, error } = await query;
    if (error !== null) rpcFailure(error);

    const owners = await emailsOf(
      data.flatMap((w) =>
        w.memberships.filter((m) => m.is_owner).map((m) => m.user_id),
      ),
    );

    const rows: PlatformWorkspaceRow[] = data.map((w) => {
      const owner = w.memberships.find((m) => m.is_owner);
      return {
        id: w.id,
        name: w.name,
        state: w.state,
        status: w.status,
        plan: w.workspace_limits?.plan ?? null,
        memberCount: w.memberships.length,
        ownerEmail: owner === undefined ? null : (owners.get(owner.user_id) ?? null),
        createdAt: w.created_at,
      };
    });
    res.json(rows);
  });

  router.get("/platform/workspaces/:id", async (req, res) => {
    const id = uuidSchema.safeParse(req.params["id"]);
    if (!id.success) {
      res.status(404).json(NOT_FOUND);
      return;
    }

    const { data, error } = await supabase
      .from("workspaces")
      .select(
        "id, name, state, status, status_reason, business_activities, business_activities_other, activated_at, suspended_at, created_at, workspace_limits(plan, seat_limit, sms_monthly_limit), memberships(user_id, is_owner)",
      )
      .eq("id", id.data)
      .maybeSingle();
    if (error !== null) rpcFailure(error);
    if (data === null) {
      res.status(404).json(NOT_FOUND);
      return;
    }

    const owner = data.memberships.find((m) => m.is_owner);
    const owners =
      owner === undefined ? new Map<string, string | null>() : await emailsOf([owner.user_id]);

    const detail: PlatformWorkspaceDetail = {
      id: data.id,
      name: data.name,
      state: data.state,
      status: data.status,
      plan: data.workspace_limits?.plan ?? null,
      memberCount: data.memberships.length,
      ownerEmail: owner === undefined ? null : (owners.get(owner.user_id) ?? null),
      createdAt: data.created_at,
      statusReason: data.status_reason,
      activatedAt: data.activated_at,
      suspendedAt: data.suspended_at,
      seatLimit: data.workspace_limits?.seat_limit ?? null,
      smsMonthlyLimit: data.workspace_limits?.sms_monthly_limit ?? null,
      businessActivities: data.business_activities,
      businessActivitiesOther: data.business_activities_other,
    };
    res.json(detail);
  });

  router.post(
    "/platform/workspaces/:id/suspend",
    async (req, res: Response<unknown, AuthedLocals>) => {
      const id = uuidSchema.safeParse(req.params["id"]);
      if (!id.success) {
        res.status(404).json(NOT_FOUND);
        return;
      }
      const body = suspendWorkspaceBodySchema.safeParse(req.body);
      if (!body.success) {
        res.status(400).json({ error: "A reason is required to suspend." });
        return;
      }

      const { error } = await supabase.rpc("platform_set_workspace_status", {
        p_workspace: id.data,
        p_status: "suspended",
        p_reason: body.data.reason,
        p_actor: res.locals.user.id,
      });
      if (error !== null) rpcFailure(error);
      res.json({ ok: true });
    },
  );

  router.post(
    "/platform/workspaces/:id/reactivate",
    async (req, res: Response<unknown, AuthedLocals>) => {
      const id = uuidSchema.safeParse(req.params["id"]);
      if (!id.success) {
        res.status(404).json(NOT_FOUND);
        return;
      }

      const { error } = await supabase.rpc("platform_set_workspace_status", {
        p_workspace: id.data,
        p_status: "active",
        p_actor: res.locals.user.id,
      });
      if (error !== null) rpcFailure(error);
      res.json({ ok: true });
    },
  );

  router.get("/platform/activation-codes", async (_req, res) => {
    const { data, error } = await supabase
      .from("activation_codes")
      .select(
        "id, label, plan, seat_limit, max_uses, use_count, expires_at, revoked_at, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (error !== null) rpcFailure(error);

    const rows: PlatformActivationCodeRow[] = data.map((c) => ({
      id: c.id,
      label: c.label,
      plan: c.plan,
      seatLimit: c.seat_limit,
      maxUses: c.max_uses,
      useCount: c.use_count,
      expiresAt: c.expires_at,
      revokedAt: c.revoked_at,
      createdAt: c.created_at,
    }));
    res.json(rows);
  });

  router.post(
    "/platform/activation-codes",
    async (req, res: Response<unknown, AuthedLocals>) => {
      const body = createActivationCodeBodySchema.safeParse(req.body);
      if (!body.success) {
        res.status(400).json({
          error: body.error.issues[0]?.message ?? "Check the form and try again.",
        });
        return;
      }

      const expiresAt =
        body.data.expiresInDays === undefined
          ? null
          : new Date(
              Date.now() + body.data.expiresInDays * 24 * 60 * 60 * 1000,
            ).toISOString();

      // The readable code exists only in this response; the database gets
      // the hash.
      const code = generateActivationCode();
      const { data, error } = await supabase.rpc(
        "platform_create_activation_code",
        {
          p_code_hash: `\\x${hashActivationCode(code)}`,
          p_label: body.data.label,
          p_plan: body.data.plan,
          ...(body.data.seatLimit !== undefined && {
            p_seat_limit: body.data.seatLimit,
          }),
          p_max_uses: body.data.maxUses,
          ...(expiresAt !== null && { p_expires_at: expiresAt }),
          p_actor: res.locals.user.id,
        },
      );
      if (error !== null) rpcFailure(error);

      const created: CreatedActivationCode = {
        id: String(data),
        code,
        label: body.data.label,
        plan: body.data.plan,
        seatLimit: body.data.seatLimit ?? null,
        maxUses: body.data.maxUses,
        expiresAt,
      };
      res.status(201).json(created);
    },
  );

  router.post(
    "/platform/activation-codes/:id/revoke",
    async (req, res: Response<unknown, AuthedLocals>) => {
      const id = uuidSchema.safeParse(req.params["id"]);
      if (!id.success) {
        res.status(404).json(NOT_FOUND);
        return;
      }

      const { error } = await supabase.rpc("platform_revoke_activation_code", {
        p_code: id.data,
        p_actor: res.locals.user.id,
      });
      if (error !== null) rpcFailure(error);
      res.json({ ok: true });
    },
  );

  router.get("/platform/audit", async (_req, res) => {
    const { data, error } = await supabase
      .from("audit_log")
      .select(
        "id, occurred_at, actor_kind, actor_user_id, workspace_id, action, target_type, target_id, details",
      )
      .order("occurred_at", { ascending: false })
      .limit(200);
    if (error !== null) rpcFailure(error);

    const rows: PlatformAuditRow[] = data.map((a) => ({
      id: a.id,
      occurredAt: a.occurred_at,
      actorKind: a.actor_kind,
      actorUserId: a.actor_user_id,
      workspaceId: a.workspace_id,
      action: a.action,
      targetType: a.target_type,
      targetId: a.target_id,
      details: a.details,
    }));
    res.json(rows);
  });

  return router;
}
