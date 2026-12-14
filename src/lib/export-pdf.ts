import { toast } from "sonner";

/** Elements marked with this class are stripped from the exported PDF. */
export const PDF_HIDE_CLASS = "pdf-hide";

/**
 * Render a DOM element into a downloadable PDF.
 * Landscape is used for grid exports, portrait for structured lists.
 */
export async function exportElementToPdf(
  element: HTMLElement,
  fileName: string,
  orientation: "landscape" | "portrait" = "landscape",
) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas-pro"),
    import("jspdf"),
  ]);

  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: "#ffffff",
    useCORS: true,
    ignoreElements: (el) => el.classList?.contains(PDF_HIDE_CLASS) ?? false,
  });

  const pdf = new jsPDF({ orientation, unit: "pt", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2;

  const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
  const w = canvas.width * ratio;
  const h = canvas.height * ratio;


  pdf.addImage(
    canvas.toDataURL("image/jpeg", 0.95),
    "JPEG",
    (pageW - w) / 2,
    (pageH - h) / 2,
    w,
    h,
  );

  pdf.save(fileName);
  toast.success(`Downloaded ${fileName}`);
}

/** "Ops_Calendar_August_2026.pdf" (month view) or "Ops_Calendar_2026.pdf" (year view). */
/** "Members_Calendar_2027.pdf", "Team_Calendar_March_2027.pdf"… (named after the calendar being viewed). */
export const pdfFileName = (date: Date, view: "month" | "year", title = "Calendar") => {
  const year = date.getFullYear();
  const name = title.trim().replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "Calendar";
  if (view === "year") return `${name}_${year}.pdf`;
  const month = date.toLocaleString("en-US", { month: "long" });
  return `${name}_${month}_${year}.pdf`;
};
