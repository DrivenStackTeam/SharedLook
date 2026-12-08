import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router";

import CaptureContent from "@/components/capture-content";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useCaptureDetail } from "@/hooks/use-captures";
import { useSignedUrls } from "@/hooks/use-signed-urls";
import { useTeam } from "@/hooks/use-team";
import { formatDateTime } from "@/lib/format";

// One update, opened from the project page's Updates list: its summary,
// transcript, photos and audio. Owner and office open any update; crew only
// their own — RLS already enforces that, so an off-limits id just lands on
// "Update not found."

function BackLink({ projectId }: { projectId: string | undefined }) {
  return (
    <Link
      to={projectId === undefined ? "/projects" : `/projects/${projectId}`}
      className="-ml-1 flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground"
    >
      <ArrowLeft className="size-5" />
      Project
    </Link>
  );
}

export default function UpdateDetail() {
  const { id, captureId } = useParams();
  const { membership } = useAuth();
  const captureQuery = useCaptureDetail(captureId);
  const teamQuery = useTeam(membership?.organizationId);
  const detail = captureQuery.data ?? null;
  const urlsQuery = useSignedUrls(
    (detail?.media ?? []).map((item) => item.storagePath),
  );

  if (captureQuery.isPending) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink projectId={id} />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Loading…
        </div>
      </div>
    );
  }

  if (captureQuery.isError) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink projectId={id} />
        <div className="mt-3 flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
          <p className="text-sm text-muted-foreground">
            Couldn't load this update — check your connection and try again.
          </p>
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-5"
            onClick={() => void captureQuery.refetch()}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (detail === null) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <BackLink projectId={id} />
        <div className="mt-3 rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          Update not found.
        </div>
      </div>
    );
  }

  const urls = urlsQuery.data ?? new Map<string, string>();
  const photos = detail.media.filter((item) => item.kind === "photo");
  const audio = detail.media.find((item) => item.kind === "audio");
  const authorName =
    detail.authorId === null
      ? "Teammate"
      : ((teamQuery.data ?? []).find((m) => m.userId === detail.authorId)
          ?.fullName ?? "Teammate");

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="mb-5">
        <BackLink projectId={id} />
        <h1 className="text-2xl font-bold text-foreground">Update</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {authorName}
          {" · "}
          {formatDateTime(detail.sentAt)}
          {" · "}
          {detail.audience === "client" ? "Client update" : "Internal"}
        </p>
      </header>

      <CaptureContent
        summary={detail.summary}
        transcript={detail.transcript}
        noteText={detail.noteText}
        photos={photos.map((item) => urls.get(item.storagePath))}
        audioUrl={audio === undefined ? undefined : urls.get(audio.storagePath)}
      />
    </div>
  );
}
