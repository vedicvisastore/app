/**
 * Shipping labels for thermal (heat) label printers: one 4 × 6 inch (100 × 150 mm) label per page, black only,
 * barcodes drawn as solid bars sized to whole printer dots (203 dpi = 0.125 mm). Built in the browser.
 */
import { jsPDF } from "jspdf";
import { code128 } from "./code128";
import { addressLines, type Business, type LabelData } from "./documents";
import { LOGO_BW, logoBw, PDF_FONT, pdfSafe, usePdfFont } from "./pdf-fonts";
import { formatDate } from "./utils";

export const LABEL_SIZE = { w: 100, h: 150 };

/** Draws a Code 128 barcode filling at most `maxW` mm, centred on cx. Returns its width. */
function barcode(doc: jsPDF, text: string, cx: number, y: number, maxW: number, h: number) {
  const widths = code128(text);
  const modules = widths.reduce((a, b) => a + b, 0) + 20; // 10 blank modules each side
  const dot = 0.125;
  const m = Math.max(dot * 2, Math.min(0.5, Math.floor(maxW / modules / dot) * dot));
  const total = modules * m;
  let x = cx - total / 2 + 10 * m;
  doc.setFillColor(0, 0, 0);
  widths.forEach((w, i) => {
    if (i % 2 === 0) doc.rect(x, y, w * m, h, "F");
    x += w * m;
  });
  return total;
}

export async function buildLabelsPdf(labels: LabelData[], from: Business): Promise<Blob> {
  const { w: W, h: H } = LABEL_SIZE;
  const doc = new jsPDF({ unit: "mm", format: [W, H], orientation: "portrait", compress: true });
  const [logo] = await Promise.all([logoBw(), usePdfFont(doc)]);
  const M = 4;
  const inner = W - 2 * M;
  const t = pdfSafe;
  const font = (size: number, weight: "normal" | "bold" = "normal") => doc.setFont(PDF_FONT, weight).setFontSize(size).setTextColor(0, 0, 0);
  const rule = (y: number, width = 0.5) => doc.setDrawColor(0, 0, 0).setLineWidth(width).line(M, y, W - M, y);

  labels.forEach((l, i) => {
    if (i > 0) doc.addPage([W, H], "portrait");
    doc.setDrawColor(0, 0, 0).setLineWidth(0.6).rect(M - 1.5, M - 1.5, W - 2 * M + 3, H - 2 * M + 3);

    // Header: logo, carrier + PREPAID
    const logoH = 15;
    doc.addImage(logo, "PNG", M + 0.5, M + 0.5, logoH * LOGO_BW.ratio, logoH, "logo-bw", "FAST");
    font(12, "bold");
    doc.text(t(l.carrier || "India Post"), W - M, M + 5, { align: "right" });
    font(10, "bold");
    const badgeW = 26;
    doc.setFillColor(0, 0, 0).rect(W - M - badgeW, M + 7.5, badgeW, 8, "F");
    doc.setTextColor(255, 255, 255).text("PREPAID", W - M - badgeW / 2, M + 13, { align: "center" });
    let y = M + 17;
    rule(y);

    // TO
    y += 5;
    font(8, "bold");
    doc.text("TO", M + 1, y);
    y += 6;
    const a = l.address;
    font(15, "bold");
    const nameLines = doc.splitTextToSize(t(a.name), inner - 2).slice(0, 2);
    doc.text(nameLines, M + 1, y);
    y += nameLines.length * 6.2;
    // Long addresses drop to a smaller size so they still fit.
    const wrap = (size: number) => addressLines(a).flatMap((s) => doc.setFont(PDF_FONT, "normal").setFontSize(size).splitTextToSize(t(s), inner - 2) as string[]);
    const size = wrap(11.5).length > 5 ? 10 : 11.5;
    font(size);
    const shown = wrap(size).slice(0, 7);
    doc.text(shown, M + 1, y);
    y += shown.length * size * 0.42 + 2;

    // PIN (big, boxed) and phone
    const pinH = 12;
    doc.setLineWidth(0.6).rect(M + 1, y, 52, pinH);
    font(8, "bold");
    doc.text("PIN", M + 3, y + 4.5);
    font(22, "bold");
    doc.text(a.pincode.split("").join(" "), M + 12, y + 9);
    font(8, "bold");
    doc.text("PHONE", M + 57, y + 4.5);
    font(12.5, "bold");
    doc.text(t(a.phone), M + 57, y + 9.5);
    y += pinH + 4;
    rule(y);

    // Tracking (India Post number when known; else space for the booking sticker)
    y += 3;
    if (l.trackingNumber) {
      barcode(doc, l.trackingNumber, W / 2, y, inner - 4, 13);
      font(10, "bold");
      doc.text(l.trackingNumber.split("").join(" "), W / 2, y + 17.5, { align: "center" });
      y += 21;
    } else {
      doc.setLineDashPattern([1.2, 1.2], 0).setLineWidth(0.3).rect(M + 1, y, inner - 2, 18);
      doc.setLineDashPattern([], 0);
      font(8);
      doc.text("Space for the India Post barcode sticker", W / 2, y + 10, { align: "center" });
      y += 21;
    }
    rule(y, 0.3);

    // Order barcode + summary
    y += 3;
    barcode(doc, l.number, W / 2, y, inner - 20, 10);
    y += 14;
    font(9.5, "bold");
    doc.text(`Order ${l.number}`, W / 2, y, { align: "center" });
    y += 4.4;
    font(8);
    doc.text(`${l.units} item${l.units === 1 ? "" : "s"}  ·  ${formatDate(l.placedAt)}`, W / 2, y, { align: "center" });
    y += 4.2;
    const contents = doc.splitTextToSize(t(l.contents), inner - 2) as string[];
    const c = contents.slice(0, 2);
    if (contents.length > 2) c[1] = `${c[1].replace(/\s*\S*$/, "")}…`;
    doc.text(c, W / 2, y, { align: "center" });
    y += c.length * 3.4 + 1.5;

    // FROM (return address) at the bottom
    const fromLines = (from.address ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
    const fromText = doc.setFontSize(8.5).splitTextToSize(t([...fromLines, from.phone ? `Phone ${from.phone}` : ""].filter(Boolean).join(", ")), inner - 2) as string[];
    const fromH = 9 + Math.min(fromText.length, 4) * 3.6;
    const fy = H - M - fromH;
    rule(fy, 0.3);
    font(7.5, "bold");
    doc.text("FROM (IF UNDELIVERED, PLEASE RETURN TO)", M + 1, fy + 4);
    font(9.5, "bold");
    doc.text(t(from.name), M + 1, fy + 8.5);
    font(8.5);
    doc.text(fromLines.length ? fromText.slice(0, 4) : ["Add the return address in Admin → Settings"], M + 1, fy + 12.3);
  });

  return doc.output("blob");
}
