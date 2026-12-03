// Step 3: the images. The phone already resized photos to JPEG (~1600 px),
// so they are downloaded and base64-encoded as they are. At most 5 photos
// go to Claude (cost), plus the receipt.

import type { ProcessingDeps } from "./deps";

export interface LoadedImage {
  kind: "photo" | "receipt";
  storagePath: string;
  base64: string;
  mediaType: string;
}

export async function loadImages(
  deps: Pick<ProcessingDeps, "supabase">,
  captureId: string,
): Promise<LoadedImage[]> {
  const media = await deps.supabase
    .from("capture_media")
    .select("kind, storage_path, mime_type, position")
    .eq("capture_id", captureId)
    .order("position", { ascending: true });
  if (media.error !== null) {
    throw new Error(`could not list the capture's files: ${media.error.message}`);
  }

  const photos = media.data.filter((row) => row.kind === "photo").slice(0, 5);
  const receipts = media.data.filter((row) => row.kind === "receipt");

  const images: LoadedImage[] = [];
  for (const row of [...photos, ...receipts]) {
    const file = await deps.supabase.storage
      .from("captures")
      .download(row.storage_path);
    if (file.error !== null || file.data === null) {
      throw new Error(
        `could not download a ${row.kind}: ${file.error?.message ?? "no data"}`,
      );
    }
    images.push({
      kind: row.kind as "photo" | "receipt",
      storagePath: row.storage_path,
      base64: Buffer.from(await file.data.arrayBuffer()).toString("base64"),
      mediaType: row.mime_type ?? "image/jpeg",
    });
  }
  return images;
}
