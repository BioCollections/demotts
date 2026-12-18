/**
 * Phone photos often carry their rotation as a note in the file (EXIF) and
 * are far larger than the ID reader needs. Like the classic upload page, this
 * redraws the photo upright, 2000 pixels on its long edge at most, as a JPEG.
 * Whatever goes wrong, the original file is sent instead.
 */
const MAX_EDGE = 2000;
const QUALITY = 0.92;
const TIMEOUT_MS = 15_000;

async function redraw(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG has no transparency: without this a see-through PNG turns black.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", QUALITY),
    );
    return blob ? new File([blob], "government-id.jpg", { type: "image/jpeg" }) : file;
  } finally {
    bitmap.close();
  }
}

export async function normalizePhoto(file: File): Promise<File> {
  if (typeof createImageBitmap !== "function") return file;
  const slow = new Promise<File>((resolve) => setTimeout(() => resolve(file), TIMEOUT_MS));
  return Promise.race([redraw(file).catch(() => file), slow]);
}
