// Collecting what someone chose or dropped on the Marketing upload screen: one file, several files, or whole
// folders (subfolders included). Hidden files and types the Marketing folder doesn't take are left out.

/** Videos, images, PDFs, Word documents and ZIPs (some browsers leave the type blank: go by the name). */
export const isUploadable = (f: { type: string; name: string }) =>
  /^(video|image)\//.test(f.type) ||
  /^application\/(pdf|zip|x-zip-compressed|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document)$/.test(
    f.type,
  ) ||
  /\.(pdf|zip|docx?|mp4|mov|m4v|webm|jpe?g|png|gif|webp|heic|tiff?)$/i.test(f.name);

/** Most files one upload takes at once. */
export const MAX_FILES = 300;

export interface Picked {
  files: File[];
  /** The folder's name when a folder was chosen or dropped (used as the default title). */
  folderName: string | null;
  /** Left out: hidden files, unsupported types, and anything past MAX_FILES. */
  skipped: number;
}

const hidden = (name: string) =>
  name.startsWith(".") || name === "Thumbs.db" || name === "desktop.ini";

/** Keeps the files that can be uploaded, in a natural order (1, 2, … 10), and counts the rest. */
export function tidy(all: File[], folderName: string | null = null): Picked {
  const ok = all.filter((f) => !hidden(f.name) && f.size > 0 && isUploadable(f));
  const path = (f: File) =>
    (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  ok.sort((a, b) =>
    path(a).localeCompare(path(b), undefined, { numeric: true, sensitivity: "base" }),
  );
  const files = ok.slice(0, MAX_FILES);
  const shown = all.filter((f) => !hidden(f.name)).length;
  return { files, folderName, skipped: shown - files.length };
}

/** From a folder picker (<input webkitdirectory>): the folder's name is the first part of each file's path. */
export function fromFolderInput(list: FileList | null): Picked {
  const all = [...(list ?? [])];
  const first =
    (all[0] as (File & { webkitRelativePath?: string }) | undefined)?.webkitRelativePath ?? "";
  return tidy(all, first.split("/")[0] || null);
}

type Entry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (f: File) => void, fail: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (ok: (e: Entry[]) => void, fail: (e: unknown) => void) => void;
  };
};

async function walk(entry: Entry, out: File[]) {
  if (out.length > MAX_FILES * 2) return; // enough to report "too many"
  if (entry.isFile && entry.file) {
    out.push(await new Promise<File>((ok, fail) => entry.file!(ok, fail)));
  } else if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    // readEntries returns the folder in batches: keep reading until it's empty.
    for (;;) {
      const batch = await new Promise<Entry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!batch.length) break;
      for (const e of batch) await walk(e, out);
    }
  }
}

/** From a drop: files, and the contents of any dropped folders. */
export async function fromDrop(dt: DataTransfer): Promise<Picked> {
  const entries = [...(dt.items ?? [])]
    .map((i) => (i.kind === "file" ? (i.webkitGetAsEntry?.() as Entry | null) : null))
    .filter((e): e is Entry => !!e);
  if (!entries.length) return tidy([...(dt.files ?? [])]);
  const out: File[] = [];
  for (const e of entries) await walk(e, out);
  const folders = entries.filter((e) => e.isDirectory);
  return tidy(out, folders.length === 1 && entries.length === 1 ? folders[0].name : null);
}
