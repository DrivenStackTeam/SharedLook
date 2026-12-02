import { useEffect, useRef, useState } from "react";

// One voice note per capture: idle -> recording -> recorded, with "denied"
// when the microphone permission is refused.
export type RecorderState =
  | { status: "idle" }
  | { status: "denied" }
  | { status: "recording"; seconds: number }
  | {
      status: "recorded";
      blob: Blob;
      mimeType: string;
      durationSeconds: number;
      url: string;
    };

export const MAX_RECORDING_SECONDS = 180;

export function isRecordingSupported(): boolean {
  return (
    typeof MediaRecorder !== "undefined" &&
    navigator.mediaDevices?.getUserMedia !== undefined
  );
}

// Chrome and Firefox record audio/webm; iPhone Safari has no webm and falls
// through to audio/mp4. Checked in this order so each browser records its
// native format.
function pickAudioMimeType(): string | undefined {
  for (const type of ["audio/webm", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return undefined;
}

export function useVoiceRecorder(): {
  state: RecorderState;
  start: () => Promise<void>;
  stop: () => void;
  discard: () => void;
} {
  const [state, setState] = useState<RecorderState>({ status: "idle" });
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef(0);
  const urlRef = useRef<string | null>(null);

  // Safety net only — the normal path releases the microphone in onstop.
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearInterval(timerRef.current);
      const recorder = recorderRef.current;
      if (recorder !== null && recorder.state === "recording") recorder.stop();
      recorder?.stream.getTracks().forEach((track) => track.stop());
      if (urlRef.current !== null) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  function stop(): void {
    const recorder = recorderRef.current;
    if (recorder !== null && recorder.state === "recording") recorder.stop();
  }

  function discard(): void {
    if (urlRef.current !== null) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setState({ status: "idle" });
  }

  async function start(): Promise<void> {
    // Asked for only here, on the tap — never on page load.
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState({ status: "denied" });
      return;
    }

    const mimeType = pickAudioMimeType();
    const recorder = new MediaRecorder(
      stream,
      mimeType === undefined ? undefined : { mimeType },
    );
    const chunks: Blob[] = [];
    // No timeslice: iPhone Safari may deliver data only when recording stops.
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => {
      // Free the microphone the moment recording ends, so the phone's
      // recording indicator turns off right away.
      stream.getTracks().forEach((track) => track.stop());
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      // Duration from the wall clock: the recorded file's own metadata
      // duration is unreliable in Chrome's webm output.
      const durationSeconds = Math.min(
        MAX_RECORDING_SECONDS,
        Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)),
      );
      const blob = new Blob(chunks, { type: recorder.mimeType });
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setState({
        status: "recorded",
        blob,
        mimeType: recorder.mimeType,
        durationSeconds,
        url,
      });
    };

    recorder.start();
    recorderRef.current = recorder;
    startedAtRef.current = Date.now();
    setState({ status: "recording", seconds: 0 });
    timerRef.current = setInterval(() => {
      const seconds = Math.round((Date.now() - startedAtRef.current) / 1000);
      if (seconds >= MAX_RECORDING_SECONDS) {
        stop();
        return;
      }
      setState({ status: "recording", seconds });
    }, 250);
  }

  return { state, start, stop, discard };
}
