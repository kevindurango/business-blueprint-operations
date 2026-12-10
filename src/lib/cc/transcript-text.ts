// Turns an uploaded meeting transcript into plain text, in the browser (nothing is uploaded until the text is ready).
// .txt as is; .vtt / .srt caption files without cue numbers and timestamps; .docx and .pdf through their libraries,
// loaded only when such a file is chosen.

export const TRANSCRIPT_ACCEPT = ".txt,.vtt,.srt,.docx,.pdf";
export const MAX_TRANSCRIPT_CHARS = 600_000;

const ext = (name: string) => name.toLowerCase().split(".").pop() ?? "";

/** WebVTT / SRT captions → "Speaker: words" lines, merging consecutive lines by the same speaker. */
export function captionsToText(raw: string): string {
  const out: string[] = [];
  for (const line of raw.replace(/\r/g, "").split("\n")) {
    const l = line.trim();
    if (!l || l === "WEBVTT" || /^NOTE\b/.test(l) || /^\d+$/.test(l) || l.includes("-->")) continue;
    // Zoom/Meet put the speaker in a <v Name> tag or as "Name: text".
    const text = l
      .replace(/<v\s+([^>]+)>/g, "$1: ")
      .replace(/<\/?[^>]+>/g, "")
      .trim();
    if (!text) continue;
    const prev = out[out.length - 1];
    const speaker = text.match(/^([^:]{1,60}):\s/)?.[1];
    if (prev && speaker && prev.startsWith(`${speaker}: `))
      out[out.length - 1] = `${prev} ${text.slice(speaker.length + 2)}`;
    else out.push(text);
  }
  return out.join("\n");
}

export async function transcriptText(file: File): Promise<string> {
  const kind = ext(file.name);
  let text: string;
  if (kind === "txt") text = await file.text();
  else if (kind === "vtt" || kind === "srt") text = captionsToText(await file.text());
  else if (kind === "docx") {
    const mammoth = await import("mammoth/mammoth.browser");
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    text = result.value;
  } else if (kind === "pdf") {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(
        content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join(""),
      );
    }
    text = pages.join("\n\n");
  } else throw new Error("Upload a .txt, .vtt, .srt, .docx or .pdf file.");
  text = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text)
    throw new Error(
      "No text found in that file. If it's a scanned PDF, export the transcript as text instead.",
    );
  if (text.length > MAX_TRANSCRIPT_CHARS)
    throw new Error(
      "That transcript is too long (over 600,000 characters). Split it and upload the parts.",
    );
  return text;
}
