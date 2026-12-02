/**
 * Noto Sans for browser-built PDFs: jsPDF's built-in Helvetica has no ₹ sign. The files in /fonts/pdf are cut down to
 * Latin + ₹ (about 17 KB each, OFL licence alongside) and fetched once, the first time a PDF needs them.
 * Devanagari is not included: jsPDF can't shape it anyway.
 */
import type { jsPDF } from "jspdf";

export const PDF_FONT = "Noto";
let files: Promise<[string, string]> | null = null;

async function base64(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load the PDF font (${res.status}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Adds Noto Sans (normal + bold) to the document and selects it. */
export async function usePdfFont(doc: jsPDF) {
  files ??= Promise.all([base64("/fonts/pdf/NotoSans-Regular.ttf"), base64("/fonts/pdf/NotoSans-Bold.ttf")]).catch((e) => {
    files = null;
    throw e;
  });
  const [regular, bold] = await files;
  doc.addFileToVFS("NotoSans-Regular.ttf", regular);
  doc.addFont("NotoSans-Regular.ttf", PDF_FONT, "normal");
  doc.addFileToVFS("NotoSans-Bold.ttf", bold);
  doc.addFont("NotoSans-Bold.ttf", PDF_FONT, "bold");
  doc.setFont(PDF_FONT, "normal");
}

/** Characters the font can't draw (e.g. Hindi) would print as gaps; swap them for "?" so it's visible. */
export const pdfSafe = (s: string) => s.replace(/[^\n\u0020-\u007E\u00A0-\u00FF\u2009\u200A\u202F\u2010-\u2015\u2018-\u201F\u2022\u2026\u2032\u2033\u20B9\u2212\u2116]/g, "?");

/** Opens a PDF in a new tab (to print), or downloads it if the browser blocks the tab. Call `prepareTab()` in the click itself. */
export function prepareTab(): Window | null {
  const w = window.open("", "_blank");
  if (w) w.document.title = "Preparing…";
  return w;
}
export function showPdf(blob: Blob, name: string, tab: Window | null) {
  const url = URL.createObjectURL(blob);
  if (tab && !tab.closed) {
    tab.location.href = url;
  } else {
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The black-and-white logo (1-bit, prints crisp on thermal printers) as a data URL, with its width / height ratio. */
export const LOGO_BW = { url: "/brand/logo-bw.png", ratio: 890 / 580 };
let logo: Promise<string> | null = null;
export function logoBw(): Promise<string> {
  logo ??= base64(LOGO_BW.url)
    .then((b) => `data:image/png;base64,${b}`)
    .catch((e) => {
      logo = null;
      throw e;
    });
  return logo;
}
