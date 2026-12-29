/**
 * Random portrait from the Globus face-fake service.
 *
 * This module is client-only (fetch + FileReader) and is imported by the
 * analysis provider, never by a server component. The service returns a
 * JPEG directly, so the bytes are turned into a data URL and kept for the
 * life of the analysis; re-renders then reuse the same face.
 *
 * If the service is slow or unavailable, the caller falls back to initials
 * rather than blocking the analysis.
 */
export const FAKE_FACE_API = "https://api2.globus.studio/v2/facefake";

export async function fetchRandomFace(): Promise<string | null> {
  try {
    const response = await fetch(FAKE_FACE_API, { cache: "no-store" });
    if (!response.ok) return null;

    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;

    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read face image"));
    reader.readAsDataURL(blob);
  });
}