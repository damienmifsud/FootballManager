// A PDF's words, page by page, read on the server (pdf.js, text only: no
// canvas, nothing drawn). The same shape the browser sends when a plan is
// read from an upload: one string a page (pageWords). Server only.
import { pageWords } from "@/lib/sessionPlanCheck";
import { PLAN_MAX } from "@/lib/sessionPlan";

// `bytes` is the PDF (a Buffer or Uint8Array). Throws when it can't be read
// or has more pages than a plan may.
export async function pdfPagesText(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false, isEvalSupported: false, verbosity: 0 }).promise;
  try {
    if (pdf.numPages > PLAN_MAX.pages) throw new Error(`more than ${PLAN_MAX.pages} pages`);
    const out = [];
    for (let n = 1; n <= pdf.numPages; n++) out.push(pageWords((await (await pdf.getPage(n)).getTextContent()).items));
    return out;
  } finally {
    await pdf.destroy().catch(() => {});
  }
}
