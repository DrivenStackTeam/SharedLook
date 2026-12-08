import { Check, ChevronDown, Mic } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

// What one processed update holds: summary, photos, voice note and its
// transcript (or the typed note). Shared by the review screen and the
// project page's update detail, so the two never drift apart.

function GreenCheck() {
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
      <Check className="size-3" aria-hidden="true" />
    </span>
  );
}

export default function CaptureContent({
  summary,
  transcript,
  noteText,
  photos,
  audioUrl,
}: {
  summary: string | null;
  transcript: string | null;
  noteText: string | null;
  // Signed urls in media order; undefined while a url is still loading.
  photos: (string | undefined)[];
  audioUrl: string | undefined;
}) {
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const noteBody = transcript ?? noteText;
  const fromVoice = transcript !== null;

  return (
    <>
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {summary !== null && (
          <li className="flex items-start gap-2.5 px-3.5 py-2.5">
            <GreenCheck />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Summary</p>
              <p className="text-sm text-muted-foreground">{summary}</p>
            </div>
          </li>
        )}
        {photos.length > 0 && (
          <li className="px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <GreenCheck />
              <p className="text-sm font-medium text-foreground">
                {photos.length === 1
                  ? "1 photo attached"
                  : `${String(photos.length)} photos attached`}
              </p>
            </div>
            <div className="mt-2 flex gap-2 overflow-x-auto pl-7.5">
              {photos.map((url, index) =>
                url === undefined ? (
                  <div
                    key={index}
                    className="h-20 w-28 shrink-0 rounded-lg border bg-muted"
                  />
                ) : (
                  <img
                    key={index}
                    src={url}
                    alt={`Photo ${String(index + 1)}`}
                    className="h-20 w-28 shrink-0 rounded-lg border object-cover"
                  />
                ),
              )}
            </div>
          </li>
        )}
        {audioUrl !== undefined && (
          <li className="flex items-center gap-2.5 px-3.5 py-2.5">
            <GreenCheck />
            <p className="shrink-0 text-sm font-medium text-foreground">
              Voice note
            </p>
            <audio controls src={audioUrl} className="h-9 w-full min-w-0" />
          </li>
        )}
      </ul>

      {noteBody !== null && (
        <div className="mt-3 overflow-hidden rounded-2xl border bg-card">
          <button
            type="button"
            onClick={() => setTranscriptOpen((open) => !open)}
            className="flex min-h-12 w-full items-center gap-2.5 px-3.5 text-sm font-medium text-foreground"
          >
            <Mic
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            {fromVoice ? "Voice note transcript" : "Typed note"}
            <ChevronDown
              className={cn(
                "ml-auto size-4 text-muted-foreground transition-transform",
                transcriptOpen && "rotate-180",
              )}
              aria-hidden="true"
            />
          </button>
          {transcriptOpen && (
            <p className="border-t bg-secondary/60 px-3.5 py-3 text-sm italic text-muted-foreground">
              “{noteBody}”
            </p>
          )}
        </div>
      )}
    </>
  );
}
