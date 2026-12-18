// Uploads a file to Google Drive from the browser with a resumable session (opened by n8n, via the app's server):
// 8 MB chunks with live progress, retries a chunk after a dropped connection, and can be cancelled. Returns only the
// file's Drive details, which is all the app keeps.
import { startDriveUploadFn } from "./drive.functions";

export interface DriveFile {
  driveFileId: string;
  driveWebViewLink: string;
  thumbnailLink: string | null;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

const CHUNK = 8 * 1024 * 1024; // a multiple of 256 KB, as Google requires
const RETRIES = 4;

/** One PUT with upload progress (fetch can't report upload progress). */
function put(
  url: string,
  body: Blob | null,
  headers: Record<string, string>,
  signal: AbortSignal,
  onSent?: (n: number) => void,
) {
  return new Promise<{ status: number; range: string | null; text: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onSent?.(e.loaded);
    xhr.onload = () =>
      resolve({
        status: xhr.status,
        range: xhr.getResponseHeader("Range"),
        text: xhr.responseText,
      });
    xhr.onerror = () => reject(new Error("network"));
    const abort = () => xhr.abort();
    signal.addEventListener("abort", abort, { once: true });
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    xhr.send(body);
  });
}

/** Where Google's copy of the upload has got to (after a dropped chunk). */
async function resumeFrom(url: string, size: number, signal: AbortSignal) {
  const r = await put(url, null, { "Content-Range": `bytes */${size}` }, signal);
  if (r.status === 200 || r.status === 201) return { done: r.text };
  const m = r.range?.match(/bytes=0-(\d+)/);
  return { offset: m ? Number(m[1]) + 1 : 0 };
}

const toDriveFile = (text: string, file: File): DriveFile => {
  const j = JSON.parse(text) as {
    id: string;
    name?: string;
    mimeType?: string;
    size?: string;
    webViewLink?: string;
    thumbnailLink?: string;
  };
  if (!j.id) throw new Error("Google Drive didn't return the file. Try again.");
  return {
    driveFileId: j.id,
    driveWebViewLink: j.webViewLink || `https://drive.google.com/file/d/${j.id}/view`,
    thumbnailLink: j.thumbnailLink ?? null,
    fileName: j.name ?? file.name,
    mimeType: j.mimeType ?? file.type,
    fileSize: Number(j.size ?? file.size),
  };
};

/** An upload folder made for several files (see createDriveFolderFn), with the token that lets us upload into it. */
export interface UploadFolder {
  id: string;
  token: string;
  webViewLink: string;
}

export async function uploadToDrive(
  file: File,
  {
    onProgress,
    signal,
    parent,
  }: { onProgress: (fraction: number) => void; signal: AbortSignal; parent?: UploadFolder },
): Promise<DriveFile> {
  if (!file.size) throw new Error("That file is empty.");
  const { uploadUrl } = await startDriveUploadFn({
    data: {
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      origin: window.location.origin,
      parent: parent ? { id: parent.id, token: parent.token } : undefined,
    },
  });
  let offset = 0;
  let tries = 0;
  onProgress(0);
  while (true) {
    if (signal.aborted) throw new DOMException("Upload cancelled", "AbortError");
    const end = Math.min(offset + CHUNK, file.size);
    try {
      const r = await put(
        uploadUrl,
        file.slice(offset, end),
        { "Content-Range": `bytes ${offset}-${end - 1}/${file.size}` },
        signal,
        (sent) => onProgress(Math.min(0.999, (offset + sent) / file.size)),
      );
      if (r.status === 200 || r.status === 201) {
        onProgress(1);
        return toDriveFile(r.text, file);
      }
      if (r.status === 308) {
        const m = r.range?.match(/bytes=0-(\d+)/);
        offset = m ? Number(m[1]) + 1 : end;
        tries = 0;
        continue;
      }
      if (r.status === 404 || r.status === 410)
        throw new Error("The upload expired. Choose the file again.");
      if (r.status < 500 && r.status !== 429)
        throw new Error(`Google Drive refused the upload (${r.status}).`);
      throw new Error("network");
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      if ((e as Error).message !== "network" || ++tries > RETRIES) {
        throw (e as Error).message === "network"
          ? new Error("The connection dropped. Check your internet and try again.")
          : e;
      }
      // Wait a moment, then ask Google how much it already has and carry on from there.
      await new Promise((res) => setTimeout(res, 1000 * 2 ** tries));
      const at = await resumeFrom(uploadUrl, file.size, signal).catch(() => ({ offset }));
      if ("done" in at && at.done) {
        onProgress(1);
        return toDriveFile(at.done, file);
      }
      if ("offset" in at) offset = at.offset ?? offset;
    }
  }
}

export const fmtBytes = (n: number) =>
  n >= 1024 ** 3
    ? `${(n / 1024 ** 3).toFixed(2)} GB`
    : n >= 1024 ** 2
      ? `${(n / 1024 ** 2).toFixed(1)} MB`
      : `${Math.max(1, Math.round(n / 1024))} KB`;

/** Reads a video's length and grabs a small preview picture (JPEG, about 320px wide), all in the browser.
 *  Never fails: if the browser can't play the file it returns nulls. */
export function videoInfo(file: File): Promise<{ seconds: number | null; thumb: string | null }> {
  if (typeof document === "undefined") return Promise.resolve({ seconds: null, thumb: null });
  if (file.type.startsWith("image/"))
    return imageThumb(file).then((thumb) => ({ seconds: null, thumb }));
  if (!file.type.startsWith("video/")) return Promise.resolve({ seconds: null, thumb: null });
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    let seconds: number | null = null;
    let done = false;
    const finish = (thumb: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      resolve({ seconds, thumb });
    };
    const timer = setTimeout(() => finish(null), 8000);
    v.muted = true;
    v.preload = "metadata";
    v.playsInline = true;
    v.onerror = () => finish(null);
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) seconds = Math.round(v.duration);
      // A frame a little way in (the first is often black).
      v.currentTime = Math.min(1, (v.duration || 0) / 3);
    };
    v.onseeked = () => {
      try {
        const w = 320;
        const h = Math.round((w * (v.videoHeight || 180)) / (v.videoWidth || 320));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = Math.min(h, 568);
        canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", 0.7);
        finish(data.length <= 110_000 ? data : null);
      } catch {
        finish(null);
      }
    };
    v.src = url;
  });
}

/** A small JPEG of a photo or graphic (about 320px wide), or null if the browser can't read it. */
function imageThumb(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const done = (v: string | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    img.onerror = () => done(null);
    img.onload = () => {
      try {
        const w = 320;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = Math.min(
          Math.round((w * img.naturalHeight) / (img.naturalWidth || w)),
          568,
        );
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", 0.7);
        done(data.length <= 110_000 ? data : null);
      } catch {
        done(null);
      }
    };
    img.src = url;
  });
}

export { fmtDuration } from "./video";
