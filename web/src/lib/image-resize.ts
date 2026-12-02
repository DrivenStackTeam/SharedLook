// Photos are shrunk on the phone before upload: a 12 MP photo is ~4000 px
// and several MB, which wastes the crew's data plan, and nothing downstream
// needs more than ~1600 px. Re-encoding to JPEG also converts iPhone HEIC
// photos (the storage bucket doesn't accept HEIC) and bakes the EXIF
// orientation into the pixels.

export const MAX_LONG_SIDE = 1600;
export const JPEG_QUALITY = 0.8;

export interface Dimensions {
  width: number;
  height: number;
}

// The size maths, kept pure so it can be unit-tested without a browser.
// Never upscales, keeps the aspect ratio, and portrait stays portrait.
export function fitWithin(
  source: Dimensions,
  maxLongSide: number,
): Dimensions {
  const { width, height } = source;
  if (width <= 0 || height <= 0) return source;

  const longSide = Math.max(width, height);
  if (longSide <= maxLongSide) return source;

  const scale = maxLongSide / longSide;
  if (width >= height) {
    return {
      width: maxLongSide,
      height: Math.max(1, Math.round(height * scale)),
    };
  }
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: maxLongSide,
  };
}

const UNREADABLE = "That photo couldn't be read — try a different one.";

// createImageBitmap applies the EXIF orientation and decodes HEIC where the
// browser can (Safari, which is where HEIC comes from). The <img> fallback
// covers browsers without the option; they apply EXIF orientation when
// decoding too.
async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return await decodeViaImageElement(file);
  }
}

function decodeViaImageElement(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(UNREADABLE));
    };
    image.src = url;
  });
}

// Always returns a JPEG, even when the photo is already small enough: one
// invariant for every stored photo (image/jpeg, orientation baked in, HEIC
// converted) instead of three cases.
export async function resizeImageToJpeg(file: Blob): Promise<Blob> {
  const source = await decode(file);
  const sourceSize =
    source instanceof HTMLImageElement
      ? { width: source.naturalWidth, height: source.naturalHeight }
      : { width: source.width, height: source.height };
  const target = fitWithin(sourceSize, MAX_LONG_SIDE);

  const canvas = document.createElement("canvas");
  canvas.width = target.width;
  canvas.height = target.height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error(UNREADABLE);
  context.drawImage(source, 0, 0, target.width, target.height);
  if (!(source instanceof HTMLImageElement)) source.close();

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY);
  });
  if (blob === null) throw new Error(UNREADABLE);
  return blob;
}
