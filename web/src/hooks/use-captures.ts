import { useQuery } from "@tanstack/react-query";

import { ApiError, apiDelete, apiPost } from "@/lib/api";
import { queryClient } from "@/lib/query-client";
import { supabase } from "@/lib/supabase";

// The ["captures"] prefix lets one invalidation refresh every job's list.
export function captureListKey(projectId: string | undefined) {
  return ["captures", "list", projectId] as const;
}

export interface CaptureListItem {
  id: string;
  authorId: string | null;
  audience: string;
  status: string;
  // The heads-up sentence. Only shown to owner and office; the UI keeps it
  // from crew, who have no use for a flag they can't act on.
  attention: string | null;
  createdAt: string;
  submittedAt: string | null;
}

async function fetchCaptures(projectId: string): Promise<CaptureListItem[]> {
  // RLS decides who sees what: crew get only their own captures, owner and
  // office get the whole job's. Drafts are skipped — they were never sent.
  const { data, error } = await supabase
    .from("captures")
    .select("id, author_id, audience, status, attention, created_at, submitted_at")
    .eq("project_id", projectId)
    .neq("status", "draft")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data.map((row) => ({
    id: row.id,
    authorId: row.author_id,
    audience: row.audience,
    status: row.status,
    attention: row.attention,
    createdAt: row.created_at,
    submittedAt: row.submitted_at,
  }));
}

export function isCaptureInFlight(capture: CaptureListItem): boolean {
  return capture.status === "pending" || capture.status === "processing";
}

export function useCaptures(projectId: string | undefined) {
  return useQuery({
    queryKey: captureListKey(projectId),
    enabled: projectId !== undefined,
    queryFn: () => (projectId === undefined ? [] : fetchCaptures(projectId)),
    // Poll every 5 seconds only while something is being processed.
    refetchInterval: (query) =>
      query.state.data?.some(isCaptureInFlight) === true ? 5000 : false,
  });
}

// ---------------------------------------------------------------------------
// One update, opened from the project page's list. Crew can only load their
// own captures — RLS returns nothing else — so this needs no role gate.

export interface CaptureDetail {
  id: string;
  projectId: string;
  authorId: string | null;
  audience: string;
  status: string;
  noteText: string | null;
  transcript: string | null;
  summary: string | null;
  attention: string | null;
  sentAt: string;
  media: { id: string; kind: string; storagePath: string }[];
}

async function fetchCaptureDetail(
  captureId: string,
): Promise<CaptureDetail | null> {
  const { data, error } = await supabase
    .from("captures")
    .select(
      "id, project_id, author_id, audience, status, note_text, transcript, summary, attention, submitted_at, created_at, capture_media(id, kind, storage_path, position)",
    )
    .eq("id", captureId)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;

  const media = [...data.capture_media]
    .sort((x, y) => (x.position ?? 0) - (y.position ?? 0))
    .map((row) => ({ id: row.id, kind: row.kind, storagePath: row.storage_path }));

  return {
    id: data.id,
    projectId: data.project_id,
    authorId: data.author_id,
    audience: data.audience,
    status: data.status,
    noteText: data.note_text,
    transcript: data.transcript,
    summary: data.summary,
    attention: data.attention,
    sentAt: data.submitted_at ?? data.created_at,
    media,
  };
}

export function useCaptureDetail(captureId: string | undefined) {
  return useQuery({
    queryKey: ["captures", "detail", captureId],
    enabled: captureId !== undefined,
    queryFn: () =>
      captureId === undefined ? null : fetchCaptureDetail(captureId),
  });
}

export interface NewDraftCapture {
  organizationId: string;
  projectId: string;
  audience: "internal" | "client";
  noteText: string | null;
  idempotencyKey: string;
}

// Creates the draft once per capture screen. Called again on "Try again" it
// updates the note and audience instead, so edits between attempts aren't
// lost (RLS allows updating your own draft). The unique idempotency_key is
// the backstop: if two creates ever race, the loser hits 23505 and adopts
// the row the winner made — two captures are impossible.
export async function ensureDraftCapture(
  input: NewDraftCapture,
  existingCaptureId: string | null,
): Promise<string> {
  if (existingCaptureId !== null) {
    const { error } = await supabase
      .from("captures")
      .update({ note_text: input.noteText, audience: input.audience })
      .eq("id", existingCaptureId);
    if (error) throw error;
    return existingCaptureId;
  }

  const { data, error } = await supabase
    .from("captures")
    .insert({
      organization_id: input.organizationId,
      project_id: input.projectId,
      audience: input.audience,
      note_text: input.noteText,
      client_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      idempotency_key: input.idempotencyKey,
    })
    .select("id")
    .single();
  if (error === null) return data.id;
  if (error.code !== "23505") throw error;

  const existing = await supabase
    .from("captures")
    .select("id")
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle();
  if (existing.error !== null) throw existing.error;
  if (existing.data === null) throw error;
  return existing.data.id;
}

export interface CaptureUpload {
  kind: "audio" | "photo" | "receipt";
  blob: Blob;
  // Without any ";codecs=..." suffix — the bucket matches plain types.
  contentType: string;
  filename: string;
  durationSeconds: number | null;
  position: number;
}

// supabase-js reports an existing object as a 409 "already exists".
function fileAlreadyThere(error: {
  message: string;
  statusCode?: string | number;
}): boolean {
  return (
    String(error.statusCode) === "409" ||
    error.message.toLowerCase().includes("already exists")
  );
}

// Both halves tolerate "already there", so a retry can walk the same list:
// the file upload and the media row are each safe to repeat.
export async function uploadCaptureItem(
  target: { organizationId: string; projectId: string; captureId: string },
  item: CaptureUpload,
): Promise<void> {
  const storagePath = `${target.organizationId}/${target.projectId}/${target.captureId}/${item.filename}`;

  const uploaded = await supabase.storage
    .from("captures")
    .upload(storagePath, item.blob, {
      contentType: item.contentType,
      upsert: false,
    });
  if (uploaded.error !== null && !fileAlreadyThere(uploaded.error)) {
    throw uploaded.error;
  }

  const inserted = await supabase.from("capture_media").insert({
    organization_id: target.organizationId,
    capture_id: target.captureId,
    kind: item.kind,
    storage_path: storagePath,
    mime_type: item.contentType,
    size_bytes: item.blob.size,
    duration_seconds: item.durationSeconds,
    position: item.position,
  });
  // 23505 on the unique storage_path: the row landed on a previous attempt.
  if (inserted.error !== null && inserted.error.code !== "23505") {
    throw inserted.error;
  }
}

// Asks the API to transcribe the capture's just-uploaded recording so the
// crew can read and fix the words before sending. null: transcription isn't
// available (no key configured) — the phone offers typing instead.
export function transcribeCapture(
  captureId: string,
): Promise<{ transcript: string | null }> {
  return apiPost<{ transcript: string | null }>(
    `/captures/${captureId}/transcribe`,
    {},
  );
}

// Removes the capture's recording, its file and its transcript — the server
// half of deleting or re-recording a voice note.
export async function deleteCaptureAudio(captureId: string): Promise<void> {
  await apiDelete<unknown>(`/captures/${captureId}/audio`);
}

// A 409 here means a previous attempt already submitted this capture — the
// phone just never heard the answer. That's success, not an error.
// The corrected transcript rides along: the browser can't write
// captures.transcript itself, so the API saves it before the flip.
export async function submitCapture(
  captureId: string,
  transcript?: string,
): Promise<void> {
  try {
    await apiPost<unknown>(
      `/captures/${captureId}/submit`,
      transcript === undefined ? {} : { transcript },
    );
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 409)) throw error;
  }
  await queryClient.invalidateQueries({ queryKey: ["captures"] });
  // Wakes the review badge, whose polling only runs while something is
  // processing — which this capture now is.
  await queryClient.invalidateQueries({ queryKey: ["review"] });
}
