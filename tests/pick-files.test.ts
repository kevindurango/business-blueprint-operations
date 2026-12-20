import { expect, test } from "bun:test";
import { MAX_FILES, isUploadable, tidy } from "../src/lib/marketing/pick-files";

const f = (name: string, type = "", size = 10) => new File([new Uint8Array(size)], name, { type });

test("keeps uploadable files in natural order, leaves out hidden, empty and unsupported ones", () => {
  const picked = tidy(
    [
      f("slide-10.jpg", "image/jpeg"),
      f(".DS_Store"),
      f("slide-2.jpg", "image/jpeg"),
      f("notes.txt", "text/plain"),
      f("empty.mp4", "video/mp4", 0),
      f("reel.MOV"),
    ],
    "Feb",
  );
  expect(picked.files.map((x) => x.name)).toEqual(["reel.MOV", "slide-2.jpg", "slide-10.jpg"]);
  expect(picked.skipped).toBe(2); // notes.txt and the empty file (.DS_Store isn't counted)
  expect(picked.folderName).toBe("Feb");
});

test("caps a huge folder", () => {
  const many = Array.from({ length: MAX_FILES + 5 }, (_, i) => f(`p${i}.png`, "image/png"));
  const picked = tidy(many);
  expect(picked.files.length).toBe(MAX_FILES);
  expect(picked.skipped).toBe(5);
});

test("isUploadable goes by type, or by name when the type is blank", () => {
  expect(isUploadable({ type: "", name: "brief.docx" })).toBe(true);
  expect(isUploadable({ type: "", name: "script.sh" })).toBe(false);
});
