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

export async function uploadToDrive(
  file: File,
  { onProgress, signal }: { onProgress: (fraction: number) => void; signal: AbortSignal },
): Promise<DriveFile> {
  if (!file.size) throw new Error("That file is empty.");
  const { uploadUrl } = await startDriveUploadFn({
    data: {
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      origin: window.location.origin,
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
