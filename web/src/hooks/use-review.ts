import type { Json } from "@sharedlook/shared";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/hooks/use-auth";
import { canEditJobs } from "@/hooks/use-jobs";
import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

// Everything here is owner/office only. RLS enforces that on the server —
// proposed_changes returns no rows to crew — and the hooks stay disabled for
// crew so the app never even asks.

export function reviewCountKey(organizationId: string | undefined) {
  return ["review", "count", organizationId] as const;
}

export function reviewListKey(organizationId: string | undefined) {
  return ["review", "list", organizationId] as const;
}

export function reviewCaptureKey(captureId: string | undefined) {
  return ["review", "capture", captureId] as const;
}

// ---------------------------------------------------------------------------
// The nav badge

export interface ReviewCount {
  // Processed captures the owner hasn't finished with: the badge number.
  // Every ready capture counts, with or without pending changes, so an
  // update that produced nothing to decide still reaches the owner.
  captures: number;
  // Captures still being processed: what keeps the polling alive.
  processing: number;
}

async function fetchReviewCount(): Promise<ReviewCount> {
  const unreviewed = await supabase
    .from("captures")
    .select("id", { count: "exact", head: true })
    .eq("status", "ready")
    .is("reviewed_at", null);
  if (unreviewed.error) throw unreviewed.error;

  const processing = await supabase
    .from("captures")
    .select("id", { count: "exact", head: true })
    .in("status", ["pending", "processing"]);
  if (processing.error) throw processing.error;

  return {
    captures: unreviewed.count ?? 0,
    processing: processing.count ?? 0,
  };
}

export function useReviewCount() {
  const { membership } = useAuth();
  return useQuery({
    queryKey: reviewCountKey(membership?.organizationId),
    enabled: membership !== null && canEditJobs(membership.role),
    queryFn: fetchReviewCount,
    // Poll only while a capture is in flight: new pending changes can only
    // appear when processing finishes. Everything else keeps the badge
    // current without polling — decisions and submits invalidate ["review"],
    // and TanStack refetches on window focus.
    refetchInterval: (query) =>
      (query.state.data?.processing ?? 0) > 0 ? 5000 : false,
  });
}

// ---------------------------------------------------------------------------
// The review list: every processed capture the owner hasn't seen yet

export interface ReviewListItem {
  captureId: string;
  projectId: string;
  projectName: string;
  authorId: string | null;
  audience: string;
  sentAt: string;
  // 0 means "nothing to approve": the capture was filed automatically and
  // only needs to be seen.
  pendingCount: number;
  attention: string | null;
}

async function fetchReviewList(): Promise<ReviewListItem[]> {
  // Ready and not yet reviewed — not "has pending changes": an update that
  // produced zero changes must still reach the owner. The embedded filter
  // (no !inner) trims proposed_changes to the pending ones without dropping
  // the capture, so their count is the "N to review" number.
  const { data, error } = await supabase
    .from("captures")
    .select(
      "id, project_id, author_id, audience, attention, submitted_at, created_at, projects(name), proposed_changes(id)",
    )
    .eq("status", "ready")
    .is("reviewed_at", null)
    .eq("proposed_changes.status", "pending")
    .order("submitted_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return data.map((row) => ({
    captureId: row.id,
    projectId: row.project_id,
    projectName: row.projects?.name ?? "Project",
    authorId: row.author_id,
    audience: row.audience,
    sentAt: row.submitted_at ?? row.created_at,
    pendingCount: row.proposed_changes.length,
    attention: row.attention,
  }));
}

export function useReviewList() {
  const { membership } = useAuth();
  return useQuery({
    queryKey: reviewListKey(membership?.organizationId),
    enabled: membership !== null && canEditJobs(membership.role),
    queryFn: fetchReviewList,
  });
}

// ---------------------------------------------------------------------------
// One capture under review

export interface ReviewMedia {
  id: string;
  kind: string;
  storagePath: string;
}

export interface ReviewChange {
  id: string;
  tier: number;
  type: string;
  targetId: string | null;
  before: Json | null;
  after: Json | null;
  reason: string | null;
  status: string;
}

export interface ReviewCaptureDetail {
  id: string;
  projectId: string;
  projectName: string;
  authorId: string | null;
  audience: string;
  noteText: string | null;
  transcript: string | null;
  summary: string | null;
  attention: string | null;
  reviewedAt: string | null;
  sentAt: string;
  media: ReviewMedia[];
  changes: ReviewChange[];
}

async function fetchReviewCapture(
  captureId: string,
): Promise<ReviewCaptureDetail | null> {
  // One literal string: supabase-js types the result by parsing it, and a
  // concatenated string defeats the parser.
  const { data, error } = await supabase
    .from("captures")
    .select(
      "id, project_id, author_id, audience, note_text, transcript, summary, attention, reviewed_at, submitted_at, created_at, projects(name), capture_media(id, kind, storage_path, position), proposed_changes(id, tier, type, target_id, before, after, reason, status, created_at)",
    )
    .eq("id", captureId)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;

  const media = [...data.capture_media]
    .sort((x, y) => (x.position ?? 0) - (y.position ?? 0))
    .map((row) => ({ id: row.id, kind: row.kind, storagePath: row.storage_path }));

  const changes = [...data.proposed_changes]
    .sort(
      (x, y) =>
        x.created_at.localeCompare(y.created_at) || x.id.localeCompare(y.id),
    )
    .map((row) => ({
      id: row.id,
      tier: row.tier,
      type: row.type,
      targetId: row.target_id,
      before: row.before,
      after: row.after,
      reason: row.reason,
      status: row.status,
    }));

  return {
    id: data.id,
    projectId: data.project_id,
    projectName: data.projects?.name ?? "Project",
    authorId: data.author_id,
    audience: data.audience,
    noteText: data.note_text,
    transcript: data.transcript,
    summary: data.summary,
    attention: data.attention,
    reviewedAt: data.reviewed_at,
    sentAt: data.submitted_at ?? data.created_at,
    media,
    changes,
  };
}

export function useReviewCapture(captureId: string | undefined) {
  const { membership } = useAuth();
  return useQuery({
    queryKey: reviewCaptureKey(captureId),
    enabled:
      captureId !== undefined &&
      membership !== null &&
      canEditJobs(membership.role),
    queryFn: () =>
      captureId === undefined ? null : fetchReviewCapture(captureId),
  });
}

// ---------------------------------------------------------------------------
// Decisions. All three go through the database functions, which apply the
// change, flip its status and write the activity row in one transaction.

async function refreshAfterDecision(): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["review"] }),
    queryClient.invalidateQueries({ queryKey: ["jobs"] }),
    queryClient.invalidateQueries({ queryKey: ["activity"] }),
    queryClient.invalidateQueries({ queryKey: ["expenses"] }),
    queryClient.invalidateQueries({ queryKey: ["captures"] }),
  ]);
}

// p_after carries the owner's edits (the expense form); leaving it out
// accepts what the AI proposed.
export async function decideChange(
  changeId: string,
  accept: boolean,
  after?: Json,
): Promise<void> {
  const { error } = await supabase.rpc("decide_change", {
    p_change_id: changeId,
    p_accept: accept,
    ...(after === undefined ? {} : { p_after: after }),
  });
  if (error) throw error;
  await refreshAfterDecision();
}

export async function acceptAllTier2(captureId: string): Promise<void> {
  const { error } = await supabase.rpc("accept_all_tier2", {
    p_capture_id: captureId,
  });
  if (error) throw error;
  await refreshAfterDecision();
}

export async function publishClientUpdate(input: {
  changeId: string;
  body: string;
  photoPaths: string[];
  confirmMoney: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc("publish_client_update", {
    p_change_id: input.changeId,
    p_body: input.body,
    p_photo_paths: input.photoPaths,
    p_confirm_money: input.confirmMoney,
  });
  if (error) throw error;
  await refreshAfterDecision();
}

// The "Mark as seen" button, for a capture that was filed automatically with
// nothing to decide. Captures with pending changes leave the inbox through
// the decision functions instead.
export async function markCaptureSeen(captureId: string): Promise<void> {
  const { error } = await supabase.rpc("mark_capture_seen", {
    p_capture_id: captureId,
  });
  if (error) throw error;
  await refreshAfterDecision();
}
