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
  // Captures with at least one pending change: the badge number.
  captures: number;
  // Captures still being processed: what keeps the polling alive.
  processing: number;
}

async function fetchReviewCount(): Promise<ReviewCount> {
  const pending = await supabase
    .from("proposed_changes")
    .select("capture_id")
    .eq("status", "pending");
  if (pending.error) throw pending.error;

  const processing = await supabase
    .from("captures")
    .select("id", { count: "exact", head: true })
    .in("status", ["pending", "processing"]);
  if (processing.error) throw processing.error;

  return {
    captures: new Set(pending.data.map((row) => row.capture_id)).size,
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
// The review list: captures with something left to decide

export interface ReviewListItem {
  captureId: string;
  projectId: string;
  projectName: string;
  authorId: string | null;
  audience: string;
  sentAt: string;
  pendingCount: number;
}

async function fetchReviewList(): Promise<ReviewListItem[]> {
  // The inner join keeps only captures that still have a pending change;
  // the filter also trims the embedded rows to those, so their count is the
  // "N to review" number.
  const { data, error } = await supabase
    .from("captures")
    .select(
      "id, project_id, author_id, audience, submitted_at, created_at, projects(name), proposed_changes!inner(id)",
    )
    .eq("proposed_changes.status", "pending")
    .order("submitted_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return data.map((row) => ({
    captureId: row.id,
    projectId: row.project_id,
    projectName: row.projects?.name ?? "Job",
    authorId: row.author_id,
    audience: row.audience,
    sentAt: row.submitted_at ?? row.created_at,
    pendingCount: row.proposed_changes.length,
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
      "id, project_id, author_id, audience, note_text, transcript, summary, submitted_at, created_at, projects(name), capture_media(id, kind, storage_path, position), proposed_changes(id, tier, type, target_id, before, after, reason, status, created_at)",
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
    projectName: data.projects?.name ?? "Job",
    authorId: data.author_id,
    audience: data.audience,
    noteText: data.note_text,
    transcript: data.transcript,
    summary: data.summary,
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
