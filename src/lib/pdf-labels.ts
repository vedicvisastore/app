/**
 * Shipping labels. Each label is drawn as a 100 × 150 mm (4 × 6 in) design, black only, and placed by the chosen
 * layout (`label-layout.ts`): one per page on a label printer roll, or 1–8 per A4 sheet, scaled and turned to fit.
 * On a roll at 100 × 150 mm the barcode bars are whole printer dots (203 dpi = 0.125 mm). Built in the browser.
 */
import { jsPDF } from "jspdf";
import { code128 } from "./code128";
import { addressLines, type Business, type LabelData } from "./documents";
import { DEFAULT_LAYOUT, fit, LABEL_DESIGN, type LabelLayout, sheet } from "./label-layout";
import { PDF_FONT, pdfSafe, usePdfFont } from "./pdf-fonts";
import { formatDate } from "./utils";

/** Draws a Code 128 barcode filling at most `maxW` mm, centred on cx. `dot` = one printer dot in drawing units. */
function barcode(doc: jsPDF, text: string, cx: number, y: number, maxW: number, h: number, dot: number) {
  const widths = code128(text);
  const modules = widths.reduce((a, b) => a + b, 0) + 20; // 10 blank modules each side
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

/** Moves drawing so the 100 × 150 design lands at `f` on the current page (PDF space is points from the bottom). */
function place(doc: jsPDF, f: { x: number; y: number; s: number; rotated: boolean }) {
  const k = doc.internal.scaleFactor;
  const P = doc.internal.pageSize.getHeight();
  const { x, y, s } = f;
  const Matrix = doc.Matrix as unknown as new (...n: number[]) => ReturnType<jsPDF["Matrix"]>;
  const m = f.rotated
    ? new Matrix(0, -s, s, 0, (x + LABEL_DESIGN.h * s - s * P) * k, (P - y) * k) // turned clockwise: top edge on the right
    : new Matrix(s, 0, 0, s, x * k, (P - y - s * P) * k);
  doc.setCurrentTransformationMatrix(m);
}

export async function buildLabelsPdf(labels: LabelData[], from: Business, layout: LabelLayout = DEFAULT_LAYOUT): Promise<Blob> {
  const { page, spots, pad } = sheet(layout);
  const doc = new jsPDF({ unit: "mm", format: [page.w, page.h], orientation: page.w > page.h ? "landscape" : "portrait", compress: true });
  await usePdfFont(doc);
  const { w: W, h: H } = LABEL_DESIGN;
  const M = 4;
  const inner = W - 2 * M;
  const t = pdfSafe;
  const font = (size: number, weight: "normal" | "bold" = "normal") => doc.setFont(PDF_FONT, weight).setFontSize(size).setTextColor(0, 0, 0);
  const rule = (y: number, width = 0.5) => doc.setDrawColor(0, 0, 0).setLineWidth(width).line(M, y, W - M, y);
  const fits = spots.map((sp) => fit(sp, pad));
  const first = layout.paper === "a4" ? layout.start - 1 : 0;

  const cutLines = () => {
    if (layout.paper !== "a4" || !layout.cutLines || spots.length < 2) return;
    doc.setDrawColor(170, 170, 170).setLineWidth(0.2).setLineDashPattern([2, 2], 0);
    const xs = [...new Set(spots.map((sp) => sp.x))].filter((x) => x > 0);
    const ys = [...new Set(spots.map((sp) => sp.y))].filter((y) => y > 0);
    for (const x of xs) doc.line(x, 0, x, page.h);
    for (const y of ys) doc.line(0, y, page.w, y);
    doc.setLineDashPattern([], 0);
  };

  const draw = (l: LabelData, s: number) => {
    // One printer dot, in drawing units; on A4 (laser/inkjet) bars needn't snap to dots.
    const dot = layout.paper === "roll" ? 0.125 / s : 0.02;
    doc.setDrawColor(0, 0, 0).setLineWidth(0.6).rect(M - 1.5, M - 1.5, W - 2 * M + 3, H - 2 * M + 3);

    // Header: store name, carrier + PREPAID
    font(17, "bold");
    doc.text(t(from.brand || "VedicVisa"), M + 1, M + 7.5);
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

    // FROM block is laid out first (anchored to the bottom) so the order section can use exactly the space left.
    const fromLines = (from.address ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
    const addrText = (fromLines.length
      ? (doc.setFont(PDF_FONT, "normal").setFontSize(10).splitTextToSize(t(`Address - ${fromLines.join(", ")}`), inner - 2) as string[])
      : ["Add the return address in Admin → Settings"]
    ).slice(0, 3);
    const phoneLine = from.phone ? t(`Phone - ${from.phone}`) : "";
    const fromH = 14 + addrText.length * 4.3 + (phoneLine ? 4.6 : 0);
    const fy = H - M - fromH;

    // Tracking (India Post number when known; else space for the booking sticker).
    // UPU S10: Code 128 with bars at least 9 mm tall when printed (12.5 mm recommended), so small A4 spots get
    // taller bars (10 mm printed at least).
    y += 3;
    if (l.trackingNumber) {
      const bh = Math.max(13, 10 / s);
      barcode(doc, l.trackingNumber, W / 2, y, inner - 4, bh, dot);
      font(10, "bold");
      doc.text(l.trackingNumber.split("").join(" "), W / 2, y + bh + 4.5, { align: "center" });
      y += bh + 8;
    } else {
      doc.setLineDashPattern([1.2, 1.2], 0).setLineWidth(0.3).rect(M + 1, y, inner - 2, 18);
      doc.setLineDashPattern([], 0);
      font(8);
      doc.text("Space for the India Post barcode sticker", W / 2, y + 10, { align: "center" });
      y += 21;
    }
    rule(y, 0.3);

    // Order barcode + summary (our own, for packing): full when there's room, else one line, else left out.
    const room = fy - y - 2;
    const summary = `Order ${l.number}  ·  ${l.units} item${l.units === 1 ? "" : "s"}`;
    if (room >= 24) {
      const contents = doc.setFont(PDF_FONT, "normal").setFontSize(8).splitTextToSize(t(l.contents), inner - 2) as string[];
      const c = contents.slice(0, room >= 31 ? 2 : room >= 27.5 ? 1 : 0);
      if (c.length && contents.length > c.length) c[c.length - 1] = `${c[c.length - 1].replace(/\s*\S*$/, "")}…`;
      const barH = Math.min(10, room - 17 - c.length * 3.4);
      y += 3;
      barcode(doc, l.number, W / 2, y, inner - 20, barH, dot);
      y += barH + 4;
      font(9.5, "bold");
      doc.text(`Order ${l.number}`, W / 2, y, { align: "center" });
      y += 4.4;
      font(8);
      doc.text(`${l.units} item${l.units === 1 ? "" : "s"}  ·  ${formatDate(l.placedAt)}`, W / 2, y, { align: "center" });
      y += 4.2;
      if (c.length) doc.text(c, W / 2, y, { align: "center" });
    } else if (room >= 14) {
      const barH = Math.min(10, room - 10);
      y += 2.5;
      barcode(doc, l.number, W / 2, y, inner - 20, barH, dot);
      font(9, "bold");
      doc.text(t(summary), W / 2, y + barH + 4.2, { align: "center" });
    } else if (room >= 6) {
      font(9, "bold");
      doc.text(t(summary), W / 2, y + (room + 3) / 2, { align: "center" });
    }

    // FROM (return address) at the bottom, large enough to read at a glance
    rule(fy, 0.3);
    font(7.5, "bold");
    doc.text("FROM (IF UNDELIVERED, PLEASE RETURN TO)", M + 1, fy + 4);
    font(11, "bold");
    doc.text(t(from.name), M + 1, fy + 9.5);
    font(10);
    doc.text(addrText, M + 1, fy + 14.3);
    if (phoneLine) {
      font(10, "bold");
      doc.text(phoneLine, M + 1, fy + 14.3 + addrText.length * 4.3 + 0.3);
    }
  };

  labels.forEach((l, i) => {
    const n = i + first;
    const spot = n % spots.length;
    if (i === 0 || spot === 0) {
      if (i > 0) doc.addPage([page.w, page.h], page.w > page.h ? "landscape" : "portrait");
      cutLines();
    }
    doc.saveGraphicsState();
    place(doc, fits[spot]);
    draw(l, fits[spot].s);
    doc.restoreGraphicsState();
  });

  return doc.output("blob");
}
